import { test } from "node:test";
import assert from "node:assert/strict";
import type { PrayerName } from "@/content/deeds";
import type { Khatm } from "@/lib/khatm";
import type { Pause, Settings } from "@/lib/settings";
import type { AppState, QadaKind } from "@/lib/store";
import type { EffectDeps, ListenControl } from "@/lib/voice/effects";
import type { ReaderHandle, ReaderState } from "@/lib/voice/reader-handle";

// the Android app's build (lib/target.ts reads this when first imported): its links end with a slash
process.env.NEXT_PUBLIC_TARGET = "android";

const PLACE = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
const TODAY = "2026-12-03";

async function load() {
  const { filled, pausedDaysAfter } = await import("@/lib/store");
  const { DEFAULT_SETTINGS } = await import("@/lib/settings");
  const { madeUp, qadaOf } = await import("@/lib/qada");
  const { khatmOf, markPara, newKhatm, endAfter } = await import("@/lib/khatm");
  const fx = await import("@/lib/voice/effects");
  const rh = await import("@/lib/voice/reader-handle");
  const { quranHref } = await import("@/lib/hrefs");

  const state = (over: Partial<AppState> = {}): AppState =>
    filled({ onboarded: true, ...over, settings: { ...DEFAULT_SETTINGS, place: PLACE, ...(over.settings ?? {}) } });

  /** The store's functions as the app has them, on a state of their own; what else is asked for, written down. */
  function deps(start: AppState, reader: ReaderHandle | null = null) {
    let s = start;
    const calls: string[] = [];
    const syncs: boolean[] = [];
    const d: EffectDeps = {
      state: () => s,
      update: (fn, opts) => {
        s = fn(s);
        syncs.push(Boolean(opts?.sync));
      },
      updateSettings: (patch: Partial<Settings>) => {
        s = { ...s, settings: { ...s.settings, ...patch } };
      },
      toggleTrack: (day: string, prayer: PrayerName) => {
        const list = s.tracks[day] ?? [];
        s = { ...s, tracks: { ...s.tracks, [day]: list.includes(prayer) ? list.filter((p) => p !== prayer) : [...list, prayer] } };
        calls.push(`toggle ${day} ${prayer}`);
      },
      qadaMadeUp: (kind: QadaKind, today: string, step: 1 | -1) => {
        s = { ...s, qada: madeUp(qadaOf(s.qada), kind, today, step) };
      },
      setListen: (patch) => {
        s = { ...s, listen: { ...(s.listen ?? {}), ...patch } };
      },
      setReciter: (id: string) => {
        s = { ...s, reciter: id };
      },
      setPause: (pause: Pause | null, today: string, day: string) => {
        s = { ...s, settings: { ...s.settings, pause: pause && pause.until >= today ? pause : null }, pauses: pausedDaysAfter(s.pauses, pause, today, day) };
        calls.push(`pause ${pause ? pause.until : "off"}`);
      },
      startKhatm: (plan: Khatm) => {
        s = { ...s, khatm: plan };
      },
      endKhatm: () => {
        s = { ...s, khatm: null };
      },
      markKhatm: (para: number, read: boolean, today: string) => {
        const k = khatmOf(s.khatm);
        if (k) s = { ...s, khatm: markPara(k, para, read, today) };
      },
      reader: () => reader,
      willPlay: (surah: number, ayah: number) => calls.push(`willPlay ${surah}:${ayah}`),
      dropPlayIntent: () => calls.push("dropPlayIntent"),
      open: (href: string) => calls.push(`open ${href}`),
      listen: (action: ListenControl) => calls.push(`listen ${action}`),
      readMeaning: (surah: number, ayah: number) => calls.push(`meaning ${surah}:${ayah}`),
    };
    return { d, calls, syncs, now: () => s };
  }

  /** A reader on screen, writing down what it is asked. */
  function fakeReader(surah: number, state: ReaderState = "idle", ayah: number | null = 1) {
    const calls: string[] = [];
    const r: ReaderHandle = {
      surah,
      ayah: () => ayah,
      state: () => state,
      play: (a) => calls.push(`play ${a}`),
      toggle: () => calls.push("toggle"),
      stop: () => calls.push("stop"),
      mark: (k) => calls.push(`mark ${k}`),
    };
    return { r, calls };
  }

  return { state, deps, fakeReader, fx, rh, quranHref, qadaOf, khatmOf, newKhatm, endAfter, DEFAULT_SETTINGS };
}

test("a prayer ticked by voice is ticked once, and ফিরিয়ে নিন unticks it; one already so changes nothing", async () => {
  const { state, deps, fx } = await load();
  const t = deps(state({ tracks: { [TODAY]: ["fajr"] } }));
  const undo = fx.applyEffect({ kind: "tick", day: TODAY, prayer: "asr", on: true }, t.d);
  assert.deepEqual(t.now().tracks[TODAY], ["fajr", "asr"]);
  assert.ok(undo);
  undo();
  assert.deepEqual(t.now().tracks[TODAY], ["fajr"]);
  // taken back by hand meanwhile: the undo doesn't tick it again
  undo();
  assert.deepEqual(t.now().tracks[TODAY], ["fajr"]);

  // already ticked: a tick is a toggle, so nothing is done and there is nothing to take back
  assert.equal(fx.applyEffect({ kind: "tick", day: TODAY, prayer: "fajr", on: true }, t.d), null);
  assert.deepEqual(t.now().tracks[TODAY], ["fajr"]);
  // an untick
  const back = fx.applyEffect({ kind: "tick", day: TODAY, prayer: "fajr", on: false }, t.d);
  assert.deepEqual(t.now().tracks[TODAY], []);
  back?.();
  assert.deepEqual(t.now().tracks[TODAY], ["fajr"]);
  assert.equal(fx.applyEffect({ kind: "tick", day: "2026-12-01", prayer: "isha", on: false }, t.d), null);
});

test("a qada made up by voice goes down by one and comes back exactly; with none left nothing changes", async () => {
  const { state, deps, fx, qadaOf } = await load();
  const t = deps(state({ qada: { left: { fajr: 3 }, log: {} } as AppState["qada"] }));
  const before = qadaOf(t.now().qada);
  const undo = fx.applyEffect({ kind: "qadaMadeUp", what: "fajr", today: TODAY }, t.d);
  assert.equal(qadaOf(t.now().qada).left.fajr, 2);
  assert.ok(undo);
  undo();
  assert.deepEqual(qadaOf(t.now().qada).left, before.left);
  assert.deepEqual(qadaOf(t.now().qada).log, before.log);

  const none = deps(state({ qada: { left: { fajr: 0 }, log: {} } as AppState["qada"] }));
  assert.equal(fx.applyEffect({ kind: "qadaMadeUp", what: "fajr", today: TODAY }, none.d), null);
  assert.equal(fx.applyEffect({ kind: "qadaMadeUp", what: "asr", today: TODAY }, none.d), null);
});

test("a settings change is taken back to exactly what it was, a deed's reminder too", async () => {
  const { state, deps, fx } = await load();
  const t = deps(state({ settings: { bnScale: 1.1 } as Settings }));
  const deedsBefore = t.now().settings.deeds;
  const undo = fx.applyEffect({ kind: "settings", patch: { bnScale: 1.2 } }, t.d);
  assert.equal(t.now().settings.bnScale, 1.2);
  undo?.();
  assert.equal(t.now().settings.bnScale, 1.1);

  const off = fx.applyEffect({ kind: "settings", patch: { deeds: [] } }, t.d);
  assert.deepEqual(t.now().settings.deeds, []);
  off?.();
  assert.deepEqual(t.now().settings.deeds, deedsBefore);
});

test("the theme, the reading speed and the reciter: changed and taken back, or left alone when already so", async () => {
  const { state, deps, fx } = await load();
  const t = deps(state({ theme: "system" }));
  const dark = fx.applyEffect({ kind: "theme", theme: "dark" }, t.d);
  assert.equal(t.now().theme, "dark");
  assert.equal(fx.applyEffect({ kind: "theme", theme: "dark" }, t.d), null);
  dark?.();
  assert.equal(t.now().theme, "system");

  // the speed: 1× unless chosen, so "স্বাভাবিক গতি" changes nothing; ০.৮× is taken back to not chosen at all
  assert.equal(fx.applyEffect({ kind: "listenRate", rate: 1 }, t.d), null);
  const slow = fx.applyEffect({ kind: "listenRate", rate: 0.8 }, t.d);
  assert.equal(t.now().listen?.rate, 0.8);
  slow?.();
  assert.equal(t.now().listen?.rate, undefined);

  // the reciter: unset reads as Alafasy, and is put back unset
  const r = fx.applyEffect({ kind: "reciter", id: "husary_muallim" }, t.d);
  assert.equal(t.now().reciter, "husary_muallim");
  assert.equal(fx.applyEffect({ kind: "reciter", id: "husary_muallim" }, t.d), null);
  r?.();
  assert.equal(t.now().reciter, undefined);
});

test("a pause of the reminders is taken back with the days noted as paused, and the reminders arranged again", async () => {
  const { state, deps, fx } = await load();
  const t = deps(state());
  const before = { pause: t.now().settings.pause ?? null, pauses: t.now().pauses };
  const undo = fx.applyEffect({ kind: "pause", pause: { until: "2026-12-05", scope: "all" }, today: TODAY, day: TODAY }, t.d);
  assert.deepEqual(t.now().settings.pause, { until: "2026-12-05", scope: "all" });
  assert.equal(t.now().pauses?.length, 1);
  assert.ok(undo);
  undo();
  assert.equal(t.now().settings.pause ?? null, before.pause);
  assert.deepEqual(t.now().pauses, before.pauses);
  assert.equal(t.syncs.at(-1), true);

  // "রিমাইন্ডার আবার চালু করো": the pause ends, and ফিরিয়ে নিন puts it back
  const paused = deps(state({ settings: { pause: { until: "2026-12-06", scope: "salah" } } as Settings, pauses: [{ from: "2026-12-02", until: "2026-12-06" }] }));
  const resume = fx.applyEffect({ kind: "pause", pause: null, today: TODAY, day: TODAY }, paused.d);
  assert.equal(paused.now().settings.pause, null);
  resume?.();
  assert.deepEqual(paused.now().settings.pause, { until: "2026-12-06", scope: "salah" });
  assert.deepEqual(paused.now().pauses, [{ from: "2026-12-02", until: "2026-12-06" }]);
});

test("a khatm plan started by voice is taken back to none, or to the plan there was", async () => {
  const { state, deps, fx, khatmOf, newKhatm, endAfter } = await load();
  const plan = newKhatm(TODAY, endAfter(TODAY, 30), 1);
  const t = deps(state());
  const undo = fx.applyEffect({ kind: "khatmStart", plan }, t.d);
  assert.deepEqual(khatmOf(t.now().khatm), plan);
  undo?.();
  assert.equal(khatmOf(t.now().khatm), null);

  const old = newKhatm("2026-11-20", "2026-12-20", 5);
  const again = deps(state({ khatm: old }));
  const back = fx.applyEffect({ kind: "khatmStart", plan }, again.d);
  assert.deepEqual(khatmOf(again.now().khatm), plan);
  back?.();
  assert.deepEqual(khatmOf(again.now().khatm), old);
});

test("a para marked read by voice is unmarked by ফিরিয়ে নিন; an unmark is put back with its own day", async () => {
  const { state, deps, fx, khatmOf, newKhatm } = await load();
  assert.equal(fx.applyEffect({ kind: "khatmMark", para: 1, read: true, today: TODAY }, deps(state()).d), null);

  const plan = { ...newKhatm("2026-12-01", "2026-12-30", 1), read: { "1": "2026-12-01" } };
  const t = deps(state({ khatm: plan }));
  assert.equal(fx.applyEffect({ kind: "khatmMark", para: 1, read: true, today: TODAY }, t.d), null);
  const mark = fx.applyEffect({ kind: "khatmMark", para: 2, read: true, today: TODAY }, t.d);
  assert.equal(khatmOf(t.now().khatm)?.read["2"], TODAY);
  mark?.();
  assert.equal(khatmOf(t.now().khatm)?.read["2"], undefined);

  const unmark = fx.applyEffect({ kind: "khatmMark", para: 1, read: false, today: TODAY }, t.d);
  assert.equal(khatmOf(t.now().khatm)?.read["1"], undefined);
  unmark?.();
  assert.equal(khatmOf(t.now().khatm)?.read["1"], "2026-12-01");
});

test("a bookmark by voice is added once and taken off by ফিরিয়ে নিন", async () => {
  const { state, deps, fx } = await load();
  const t = deps(state({ bookmarks: ["q:1:1"] }));
  assert.equal(fx.applyEffect({ kind: "bookmark", key: "q:1:1", on: true }, t.d), null);
  const undo = fx.applyEffect({ kind: "bookmark", key: "q:2:255", on: true }, t.d);
  assert.deepEqual(t.now().bookmarks, ["q:1:1", "q:2:255"]);
  undo?.();
  assert.deepEqual(t.now().bookmarks, ["q:1:1"]);

  const s = state({ bookmarks: ["q:1:1"] });
  assert.equal(fx.withBookmark(s, "q:1:1", true), s);
  assert.deepEqual(fx.withBookmark(s, "q:1:1", false).bookmarks, []);
  assert.deepEqual(fx.withBookmark({ ...s, bookmarks: undefined as unknown as string[] }, "q:3:3", true).bookmarks, ["q:3:3"]);
});

test("a surah played by voice: the reader on screen plays it, else its page opens to play it; ফিরিয়ে নিন stops it", async () => {
  const { state, deps, fakeReader, fx, quranHref } = await load();
  // the reader shows that surah: it plays from the ayah, nothing opens
  const here = fakeReader(36);
  const t = deps(state(), here.r);
  const undo = fx.applyEffect({ kind: "play", surah: 36, ayah: 5 }, t.d);
  assert.deepEqual(here.calls, ["play 5"]);
  assert.deepEqual(t.calls, []);
  undo?.();
  assert.deepEqual(here.calls, ["play 5", "stop"]);
  assert.deepEqual(t.calls, ["dropPlayIntent"]);

  // another surah (or none) on screen: its page opens and plays once its ayahs are there
  const away = deps(state(), fakeReader(18).r);
  const back = fx.applyEffect({ kind: "play", surah: 36, ayah: 1 }, away.d);
  assert.deepEqual(away.calls, ["willPlay 36:1", `open ${quranHref(36)}`]);
  assert.equal(quranHref(36), "/quran/36/");
  back?.();
  assert.deepEqual(away.calls.slice(2), ["dropPlayIntent", "listen stop"]);

  const none = deps(state());
  fx.applyEffect({ kind: "play", surah: 2, ayah: 255 }, none.d);
  assert.deepEqual(none.calls, ["willPlay 2:255", "open /quran/2/#255"]);
});

test("the recitation paused, resumed or stopped by voice; a pause and a resume are taken back, a stop is not", async () => {
  const { state, deps, fx } = await load();
  const t = deps(state());
  const pause = fx.applyEffect({ kind: "listen", action: "pause" }, t.d);
  pause?.();
  const resume = fx.applyEffect({ kind: "listen", action: "resume" }, t.d);
  resume?.();
  assert.equal(fx.applyEffect({ kind: "listen", action: "stop" }, t.d), null);
  assert.deepEqual(t.calls, ["listen pause", "listen resume", "listen resume", "listen pause", "listen stop"]);

  // a meaning read is not taken back
  assert.equal(fx.applyEffect({ kind: "speakMeaning", surah: 2, ayah: 255 }, t.d), null);
  assert.equal(t.calls.at(-1), "meaning 2:255");
});

test("only the changes that sound wait for the answer to have been said", async () => {
  const { fx, newKhatm } = await load();
  assert.equal(fx.makesSound({ kind: "play", surah: 36, ayah: 1 }), true);
  assert.equal(fx.makesSound({ kind: "speakMeaning", surah: 2, ayah: 255 }), true);
  assert.equal(fx.makesSound({ kind: "listen", action: "resume" }), true);
  // a pause or a stop quiets it: at once, so it stays quiet once the voice gives the sound back
  assert.equal(fx.makesSound({ kind: "listen", action: "pause" }), false);
  assert.equal(fx.makesSound({ kind: "listen", action: "stop" }), false);
  for (const e of [
    { kind: "tick", day: TODAY, prayer: "asr", on: true },
    { kind: "theme", theme: "dark" },
    { kind: "bookmark", key: "q:1:1", on: true },
    { kind: "khatmStart", plan: newKhatm(TODAY, "2026-12-30", 1) },
    { kind: "listenRate", rate: 0.8 },
  ] as const) {
    assert.equal(fx.makesSound(e), false, e.kind);
  }
});

test("the reader on screen is registered while its page is open, and a newer one isn't taken away by an older one", async () => {
  const { fakeReader, rh } = await load();
  const a = fakeReader(18).r;
  const b = fakeReader(36).r;
  const offA = rh.registerReader(a);
  assert.equal(rh.readerHandle(), a);
  const offB = rh.registerReader(b);
  offA(); // the page before goes after the new one came
  assert.equal(rh.readerHandle(), b);
  offB();
  assert.equal(rh.readerHandle(), null);
});

test("a surah's page opened to play takes its ayah once, within half a minute; another surah's page leaves it", async () => {
  const { rh } = await load();
  const t0 = 1_000_000;
  rh.willPlay(36, 5, t0);
  assert.equal(rh.takePlayIntent(18, t0 + 100), null); // the page before, finding its ayahs late
  assert.equal(rh.takePlayIntent(36, t0 + 200), 5);
  assert.equal(rh.takePlayIntent(36, t0 + 300), null); // used up

  rh.willPlay(36, 1, t0);
  assert.equal(rh.takePlayIntent(36, t0 + rh.PLAY_INTENT_MS), null); // too late
  assert.equal(rh.takePlayIntent(36, t0 + 1), null); // and gone

  rh.willPlay(36, 1, t0);
  rh.dropPlayIntent(); // "ফিরিয়ে নিন" before the page opened
  assert.equal(rh.takePlayIntent(36, t0 + 1), null);
});

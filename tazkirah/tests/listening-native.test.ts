/**
 * The app's side of what RecitationService plays for the user (recitation-native.ts): "শুনুন", the reader's
 * listening and the downloads reach the Recitation plugin with the right options, and its events come back.
 * A fake Android bridge stands in for the plugin (the shape @capacitor/core reads from globalThis.Capacitor).
 */
import { test } from "node:test";
import assert from "node:assert/strict";

type Call = { call: string; options: Record<string, unknown> };
const calls: Call[] = [];
const results: Record<string, unknown> = {};
const emitters: Record<string, (e: unknown) => void> = {};
const METHODS = [
  "speak",
  "stopSpeaking",
  "listen",
  "listenControl",
  "listenOptions",
  "listenState",
  "download",
  "cancelDownload",
  "deleteDownload",
  "downloadStatus",
  "voice",
  "installVoice",
  "prefs",
  "addListener",
  "removeListener",
];
(globalThis as Record<string, unknown>).Capacitor = {
  PluginHeaders: [{ name: "Recitation", methods: METHODS.map((name) => ({ name, rtype: name === "addListener" ? "callback" : "promise" })) }],
  nativePromise: (plugin: string, method: string, options: Record<string, unknown>) => {
    calls.push({ call: `${plugin}.${method}`, options });
    const r = results[`${plugin}.${method}`] ?? {};
    return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
  },
  nativeCallback: (plugin: string, method: string, options: { eventName?: string }, cb: (e: unknown) => void) => {
    calls.push({ call: `${plugin}.${method}`, options });
    if (options.eventName) emitters[options.eventName] = cb;
    return `listener-${options.eventName}`;
  },
};

const last = (name: string) => [...calls].reverse().find((c) => c.call === `Recitation.${name}`)?.options;
const tick = () => new Promise((r) => setTimeout(r, 0));

test("শুনুন: the text, its pace and its token go to the phone; its events come back", async () => {
  const native = await import("@/lib/recitation-native");
  await native.speakNative("তিনি বললেন।\nসহীহ বুখারী ১।", 0.8, 5, "সহীহ বুখারী ১");
  assert.deepEqual(last("speak"), { text: "তিনি বললেন।\nসহীহ বুখারী ১।", rate: 0.8, token: 5, title: "সহীহ বুখারী ১" });
  const seen: unknown[] = [];
  const off = native.onSpeech((e) => seen.push(e));
  await tick();
  emitters.speech?.({ token: 5, state: "playing" });
  assert.deepEqual(seen, [{ token: 5, state: "playing" }]);
  off();
  await native.stopSpeakingNative(5);
  assert.deepEqual(last("stopSpeaking"), { token: 5 });
});

test("the reader's listening: the plan, the buttons, the options and the state", async () => {
  const native = await import("@/lib/recitation-native");
  const { nativePlan, DEFAULT_LISTEN } = await import("@/lib/listen-plan");
  const plan = nativePlan({ token: 9, reciter: "minshawi_teacher", surah: 112, start: 2, prefs: { ...DEFAULT_LISTEN, repeat: 3 }, translation: "zakaria" });
  await native.listenNative(plan);
  const sent = last("listen") as { plan: typeof plan };
  assert.equal(sent.plan.token, 9);
  assert.equal(sent.plan.repeat, 3);
  assert.deepEqual(sent.plan.servers, ["https://everyayah.com/data/Minshawy_Teacher_128kbps/{sa}.mp3"]);
  await native.controlListening("toggle");
  assert.deepEqual(last("listenControl"), { action: "toggle" });
  await native.listeningOptions({ meaning: true, rate: 0.8 });
  assert.deepEqual(last("listenOptions"), { meaning: true, rate: 0.8 });
  // nothing going on: null; something going on: its state
  results["Recitation.listenState"] = {};
  assert.equal(await native.listeningNow(), null);
  results["Recitation.listenState"] = { token: 9, surah: 112, ayah: 3, rep: 2, part: "recite", state: "playing" };
  assert.equal((await native.listeningNow())?.ayah, 3);
  results["Recitation.listenState"] = new Error("not in this app version");
  assert.equal(await native.listeningNow(), null);
  const seen: number[] = [];
  native.onListening((e) => seen.push(e.ayah));
  await tick();
  emitters.listen?.({ token: 9, surah: 112, ayah: 4, rep: 1, part: "recite", state: "loading" });
  assert.deepEqual(seen, [4]);
});

test("downloads: what starts one, its status, cancel and delete; failures read as nothing done", async () => {
  const native = await import("@/lib/recitation-native");
  results["Recitation.download"] = { started: true };
  assert.deepEqual(await native.downloadSurah({ reciter: "husary_muallim", servers: ["https://a/{sa}.mp3"], surah: 2, total: 286, before: 7 }), { started: true });
  assert.deepEqual(last("download"), { reciter: "husary_muallim", servers: ["https://a/{sa}.mp3"], surah: 2, total: 286, before: 7 });
  // another download going on (one at a time): which one, so the page can say so and offer to cancel it
  results["Recitation.download"] = { started: false, running: { reciter: "alafasy", surah: 2, done: 120, total: 286 } };
  assert.deepEqual(await native.downloadSurah({ reciter: "husary_muallim", servers: ["https://a/{sa}.mp3"], surah: 3, total: 200, before: 293 }), {
    started: false,
    running: { reciter: "alafasy", surah: 2, done: 120, total: 286 },
  });
  results["Recitation.download"] = { started: false, running: { surah: "2" } };
  assert.deepEqual(await native.downloadSurah({ reciter: "husary_muallim", servers: ["https://a/{sa}.mp3"], surah: 3, total: 200, before: 293 }), { started: false });
  results["Recitation.download"] = new Error("busy");
  assert.deepEqual(await native.downloadSurah({ reciter: "husary_muallim", servers: [], surah: 3, total: 200, before: 293 }), { started: false });
  results["Recitation.downloadStatus"] = { files: 286, bytes: 42_000_000, total: 286, complete: true, running: false, done: 286 };
  assert.equal((await native.downloadStatus("husary_muallim", 2, 286))?.complete, true);
  results["Recitation.downloadStatus"] = new Error("web");
  assert.equal(await native.downloadStatus("husary_muallim", 2, 286), null);
  await native.cancelDownload("husary_muallim", 2);
  assert.deepEqual(last("cancelDownload"), { reciter: "husary_muallim", surah: 2 });
  results["Recitation.deleteDownload"] = { deleted: 286 };
  assert.equal(await native.deleteDownload("husary_muallim", 2), 286);
  const seen: string[] = [];
  native.onDownload((e) => seen.push(`${e.state}:${e.done}/${e.total}${e.error ? `:${e.error}` : ""}`));
  await tick();
  emitters.download?.({ reciter: "husary_muallim", surah: 2, done: 40, total: 286, bytes: 1, state: "error", error: "space" });
  assert.deepEqual(seen, ["error:40/286:space"]);
});

test("the sound settings carry the full-screen reminder's text size and what the voice may read", async () => {
  const native = await import("@/lib/recitation-native");
  const { SPEECH_RULES } = await import("@/lib/speech");
  await native.setSoundPrefs({ title: "first", loud: false, textScale: 1.3, rules: SPEECH_RULES });
  assert.deepEqual(last("prefs"), { title: "first", loud: false, textScale: 1.3, rules: SPEECH_RULES });
});

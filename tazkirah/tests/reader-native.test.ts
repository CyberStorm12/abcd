import { test } from "node:test";
import assert from "node:assert/strict";

/** A fake Android bridge for the Recitation plugin (the shape @capacitor/core reads from globalThis.Capacitor). */
const calls: { call: string; options: { token?: number; urls?: string[] } }[] = [];
/** What a native method resolves with (default {}); an Error rejects. */
const results: Record<string, unknown> = {};
let emit: ((e: { token: number; state: string }) => void) | null = null;
(globalThis as Record<string, unknown>).Capacitor = {
  PluginHeaders: [
    {
      name: "Recitation",
      methods: ["play", "stop", "voice", "installVoice", "addListener", "removeListener"].map((name) => ({ name, rtype: name === "addListener" ? "callback" : "promise" })),
    },
  ],
  nativePromise: (plugin: string, method: string, options: { token?: number }) => {
    calls.push({ call: `${plugin}.${method}`, options });
    const r = results[`${plugin}.${method}`] ?? {};
    return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
  },
  nativeCallback: (plugin: string, method: string, options: { token?: number }, cb: (e: { token: number; state: string }) => void) => {
    calls.push({ call: `${plugin}.${method}`, options });
    emit = cb;
    return "listener-1";
  },
};

const plays = () => calls.filter((c) => c.call === "Recitation.play").map((c) => c.options.token);
const tick = () => new Promise((r) => setTimeout(r, 0));

function recorder() {
  const seen: string[] = [];
  const on = { playing: () => seen.push("playing"), ended: () => seen.push("ended"), error: () => seen.push("error"), stopped: () => seen.push("stopped") };
  return { seen, on };
}

test("the phone's player: stop wins over a play still starting, events go to the current token only", async () => {
  const native = await import("@/lib/recitation-native");

  // stopped while the event listener was still being set up: nothing may start playing
  const first = recorder();
  const pending = native.playNative(["https://a/1.mp3"], 1, first.on);
  void native.stopNative();
  await pending;
  assert.deepEqual(plays(), []);

  // a later play goes through
  const second = recorder();
  await native.playNative(["https://a/2.mp3"], 2, second.on);
  assert.deepEqual(plays(), [2]);
  assert.ok(emit, "listening for state events");
  emit!({ token: 1, state: "playing" }); // the abandoned request
  emit!({ token: 2, state: "playing" });
  emit!({ token: 2, state: "stopped" }); // a call took the audio
  assert.deepEqual(first.seen, []);
  assert.deepEqual(second.seen, ["playing", "stopped"]);

  // two quick taps: only the second ayah plays
  const third = recorder();
  const fourth = recorder();
  await Promise.all([native.playNative(["https://a/3.mp3"], 3, third.on), native.playNative(["https://a/4.mp3"], 4, fourth.on)]);
  assert.deepEqual(plays(), [2, 4]);
  emit!({ token: 3, state: "ended" });
  emit!({ token: 4, state: "ended" });
  assert.deepEqual(third.seen, []);
  assert.deepEqual(fourth.seen, ["ended"]);

  // after stop, nothing reaches the reader
  await native.stopNative();
  emit!({ token: 4, state: "error" });
  assert.deepEqual(fourth.seen, ["ended"]);
  await tick();
  assert.equal(calls.filter((c) => c.call === "Recitation.addListener").length, 1);
});

test("the Bengali voice: what the phone reports, and whether its download screen opened", async () => {
  const native = await import("@/lib/recitation-native");
  results["Recitation.voice"] = { engine: true, bengali: false, google: true };
  assert.deepEqual(await native.voiceStatus(), { bengali: false, google: true });
  results["Recitation.voice"] = { engine: true, bengali: false, google: false };
  assert.deepEqual(await native.voiceStatus(), { bengali: false, google: false });
  results["Recitation.voice"] = { engine: true, bengali: true }; // an older app build doesn't say
  assert.deepEqual(await native.voiceStatus(), { bengali: true, google: true });
  results["Recitation.voice"] = new Error("no bridge");
  assert.equal(await native.voiceStatus(), null);
  results["Recitation.installVoice"] = { opened: false };
  assert.equal(await native.installBengaliVoice(), false);
  results["Recitation.installVoice"] = { opened: true };
  assert.equal(await native.installBengaliVoice(), true);
  results["Recitation.installVoice"] = {}; // an older app build said nothing
  assert.equal(await native.installBengaliVoice(), true);
  results["Recitation.installVoice"] = new Error("failed");
  assert.equal(await native.installBengaliVoice(), false);
});

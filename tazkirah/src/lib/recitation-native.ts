"use client";

/**
 * Android app only: recitation through the phone's own media player (RecitationPlugin.java), for
 * when the web view can't play it. Each request carries a token; events for an older one are dropped.
 */
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";

type State = "playing" | "ended" | "error";

interface RecitationPlugin {
  play(options: { urls: string[]; token: number }): Promise<void>;
  stop(): Promise<void>;
  addListener(event: "state", listener: (e: { token: number; state: State }) => void): Promise<PluginListenerHandle>;
}

const Recitation = registerPlugin<RecitationPlugin>("Recitation");

let current: { token: number; on: Record<State, () => void> } | null = null;
let listening: Promise<PluginListenerHandle> | null = null;

export async function playNative(urls: string[], token: number, on: Record<State, () => void>) {
  listening ??= Recitation.addListener("state", (e) => {
    if (current && current.token === e.token) current.on[e.state]?.();
  });
  await listening;
  current = { token, on };
  await Recitation.play({ urls, token });
}

export async function stopNative() {
  current = null;
  await Recitation.stop().catch(() => {});
}

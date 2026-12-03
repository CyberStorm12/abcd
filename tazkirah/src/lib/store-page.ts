"use client";

/**
 * "Play Store-এ আপডেট দেখুন" (About, in the Android app only): the app's own page in the Play Store app, or on the
 * Play website where that app isn't there (android/.../StorePlugin.java). The app never looks for updates itself
 * and fetches nothing for this; the person looks, in the Play Store.
 */
import { registerPlugin } from "@capacitor/core";

interface StorePagePlugin {
  /** Opens the page; `opened` false when neither the Play Store nor a browser could. */
  open(): Promise<{ opened: boolean }>;
}

const StorePage = registerPlugin<StorePagePlugin>("StorePage");

/** Whether the page opened. Never throws: an older app without the plugin answers false. */
export async function openStorePage(): Promise<boolean> {
  try {
    return (await StorePage.open()).opened === true;
  } catch {
    return false;
  }
}

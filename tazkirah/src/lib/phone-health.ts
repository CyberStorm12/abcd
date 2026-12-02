/**
 * Whether this phone lets the reminders come (android/.../PhoneCarePlugin.java health()), and what to
 * do about what doesn't: pure, so the card's choices can be tested off the phone. Phones common in
 * Bangladesh (Xiaomi, Oppo/Realme, Vivo, Infinix/Tecno/itel, Samsung) stop an app's alarms to save
 * battery unless it is let run in the background, often on a page of the maker's own.
 */

/** What health() reports. */
export type Health = {
  /** battery optimisation leaves the app alone */
  battery: boolean;
  /** alarms come at the exact minute ("Alarms & reminders", Android 12+) */
  exact: boolean;
  /** full-screen notifications are allowed (Android 14+ can stop them) */
  fullScreen: boolean;
  notifications: boolean;
  maker: Maker;
  manufacturer: string;
  /** Android Go: no app may show over others */
  goPhone: boolean;
  /** reminders of the last week, and how many of them came 5 minutes late or more, or never */
  recent: number;
  late: number;
  /**
   * a ringing alarm could be answered: its notification shows (notifications on, the alarms' category not
   * turned off) or its screen does ("display over other apps"); unset from an app without the alarms
   */
  alarm?: boolean;
};

export type Maker = "xiaomi" | "oppo" | "vivo" | "transsion" | "samsung" | "huawei" | "other";

/** What can be off, in the order the card lists it. */
export type Issue = "battery" | "late" | "exact" | "fullScreen";

/** At least this many reminders in the week, and this share of them late, before "late" is said. */
const LATE_MIN = 3;
const LATE_SHARE = 0.2;

/**
 * Whether this phone may stop the app in the background, alarms and all: a maker known for it (Xiaomi,
 * Oppo/Realme, Vivo, Infinix/Tecno, Samsung, Huawei), with battery optimisation on, whose own page the user
 * hasn't been taken to (`makerOpened`: AppState.makerOpened; the app can't read that page). Elsewhere
 * battery optimisation alone doesn't hold exact alarms back: only reminders seen coming late say so.
 */
export function mayStop(h: Pick<Health, "battery" | "maker">, makerOpened: boolean): boolean {
  return h.maker !== "other" && !h.battery && !makerOpened;
}

/**
 * What is off, for the card (shown only when this isn't empty). In the settings the exact-alarm and
 * full-screen rows have cards of their own (`all` false); at the end of the setup every one is listed.
 * Notifications are the notification card's. `fullScreenWanted`: some reminders cover the screen;
 * `makerOpened`: the maker's own page has been opened from the card (mayStop).
 */
export function healthIssues(h: Health, opts: { all: boolean; fullScreenWanted: boolean; makerOpened?: boolean }): Issue[] {
  const out: Issue[] = [];
  if (mayStop(h, opts.makerOpened === true)) out.push("battery");
  if (h.recent >= LATE_MIN && h.late >= LATE_MIN && h.late / h.recent >= LATE_SHARE) out.push("late");
  if (opts.all && !h.exact) out.push("exact");
  if (opts.all && opts.fullScreenWanted && !h.fullScreen) out.push("fullScreen");
  return out;
}

/**
 * The maker's own page and what to do there: the button opens it (PhoneCarePlugin.openMaker), these
 * words say what to switch on. null where there is no such page.
 */
export const MAKER_STEPS: Record<Exclude<Maker, "other">, { button: string; steps: string }> = {
  xiaomi: { button: "Autostart খুলুন", steps: "Autostart-এর তালিকায় তাযকিরাহ চালু করুন। অ্যাপের Battery saver থাকলে “No restrictions” দিন।" },
  oppo: { button: "Auto launch খুলুন", steps: "Auto launch (বা Startup manager)-এ তাযকিরাহ চালু করুন।" },
  vivo: { button: "Background খুলুন", steps: "Background startup / Auto-start-এ তাযকিরাহ চালু করুন।" },
  transsion: { button: "Phone Master খুলুন", steps: "Phone Master → Auto-start management-এ তাযকিরাহ চালু করুন।" },
  samsung: { button: "ব্যাটারি সেটিংস খুলুন", steps: "Background usage limits → Never sleeping apps-এ তাযকিরাহ যোগ করুন।" },
  huawei: { button: "App launch খুলুন", steps: "App launch-এ তাযকিরাহর “Manage automatically” বন্ধ করে তিনটি সুইচই চালু রাখুন।" },
};

/** What to do on the battery optimisation list (ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS), which every Android 6+ has. */
export const BATTERY_STEPS = "তালিকায় “All apps” বা “সব অ্যাপ” বেছে তাযকিরাহ খুঁজুন, তারপর “Don’t optimize” বা “Unrestricted” দিন।";

/** A volume at 0, or at a fifth of the way up or less: media (recitation, reading, the spoken title), or alarms, would not be heard. */
export function volumeLow(level: number, max: number): boolean {
  if (!Number.isFinite(level) || !Number.isFinite(max) || max <= 0) return false;
  return level <= 0 || level / max <= 0.2;
}

// PLACEHOLDER with the final shape: the engine replaces this file (what can be said, for "কী কী বলা যায়").
import type { Intent, VoiceLang } from "./types";

/** A group of examples on the help page: its title, and each example as it is said with what it does. */
export type HelpGroup = { title: string; items: { say: string; intent: Intent }[] };

export const VOICE_HELP: Record<VoiceLang, HelpGroup[]> = { bn: [], en: [] };

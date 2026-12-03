/**
 * The voice sheet's own words (components/voice/voice-sheet.tsx), in the person's "ভয়েসের ভাষা": the answers
 * themselves come from plan.ts. Shown only: what is said aloud is the answer (plan.say), never these lines.
 */
import type { VoiceErrorCode } from "@/lib/voice-native";
import type { VoiceLang } from "@/lib/voice/types";

export type SheetWords = {
  /** The sheet's heading. */
  title: string;
  /** The heading's close button, and the one at the foot of an answer. */
  close: string;
  closeSheet: string;
  /** Opened without listening (its help). */
  helpLead: string;
  examples: string[];
  speak: string;
  allExamples: string;
  /** Before the phone asks for the microphone. */
  intro: string;
  introYes: string;
  cancel: string;
  /** The microphone refused. */
  denied: string;
  openSettings: string;
  /** Listening. */
  starting: string;
  listening: string;
  hearing: string;
  stop: string;
  thinking: string;
  /** The question waiting for its হ্যাঁ/না while listening, and under an answer that didn't get it. */
  waiting: (question: string) => string;
  answerHint: string;
  /** Under the choices: they can be said too, like `example`. */
  choiceHint: (example: string) => string;
  firstOne: string;
  yesWord: string;
  /** Answers are spoken but the phone has no voice for the language. */
  noVoice: string;
  getVoice: string;
  /** The answer. */
  heard: (text: string) => string;
  again: string;
  typeSearch: string;
  undo: string;
  undone: string;
  tryThese: string;
  meaningFailed: string;
  /** No internet: the language for hearing it without. */
  download: string;
  downloading: string;
  downloadFailed: string;
  /** Why a listening ended without words. */
  errors: Record<VoiceErrorCode, string>;
};

const BN: SheetWords = {
  title: "ভয়েসে বলুন",
  close: "বন্ধ",
  closeSheet: "বন্ধ করুন",
  helpLead: "মাইক চাপুন, তারপর বলুন। যেমন:",
  examples: ["পরের নামাজ কখন", "সূরা কাহফ খোলো", "সকালের আমল", "কিবলা কোন দিকে"],
  speak: "বলুন",
  allExamples: "কী কী বলা যায়, সব দেখুন",
  intro: "মাইক চাপলে তবেই শোনে, কয়েক সেকেন্ড। যতটুকু বলেন, শুধু সেটুকু লেখায় রূপ দিতে Google-এর কাছে যায়। অ্যাপ আপনার কণ্ঠ রাখে না, নিজের কোনো সার্ভারে পাঠায় না।",
  introYes: "ঠিক আছে, শুরু করুন",
  cancel: "বাতিল",
  denied: "মাইক ব্যবহারের অনুমতি দেওয়া নেই। ফোনের সেটিংসে অ্যাপের অনুমতিতে গিয়ে মাইক্রোফোন চালু করুন, তারপর আবার মাইক চাপুন।",
  openSettings: "সেটিংস খুলুন",
  starting: "মাইক চালু হচ্ছে…",
  listening: "শুনছি… বলুন",
  hearing: "শুনতে পাচ্ছি",
  stop: "থামুন",
  thinking: "বুঝে নিচ্ছি…",
  waiting: (q) => `প্রশ্নটি: ${q}`,
  answerHint: "বোতাম চাপুন, অথবা মাইক চেপে “হ্যাঁ” বা “না” বলুন।",
  choiceHint: (x) => `বোতাম চাপুন, অথবা “আবার বলুন” চেপে বলুন, যেমন “${x}”।`,
  firstOne: "প্রথমটা",
  yesWord: "হ্যাঁ",
  noVoice: "এই ফোনে বাংলা কণ্ঠ নেই, তাই উত্তর শুধু পর্দায় দেখাচ্ছে।",
  getVoice: "কণ্ঠ নামানোর উপায় দেখুন",
  heard: (t) => `শুনেছি: “${t}”`,
  again: "আবার বলুন",
  typeSearch: "লিখে খুঁজুন",
  undo: "ফিরিয়ে নিন",
  undone: "ফিরিয়ে নেওয়া হয়েছে, আগের মতো আছে।",
  tryThese: "এভাবে বলে দেখুন:",
  meaningFailed: "অর্থটি পড়ে শোনানো গেল না।",
  download: "ইন্টারনেট ছাড়া চালাতে ভাষাটা নামিয়ে নিন",
  downloading: "নামানো শুরু হয়েছে। শেষ হলে ইন্টারনেট ছাড়াও বলতে পারবেন।",
  downloadFailed: "এই ফোনে ভাষাটা নামানো শুরু করা গেল না।",
  errors: {
    network: "ইন্টারনেট নেই। ভয়েস বুঝতে ইন্টারনেট লাগে।",
    "no-speech": "কিছু শুনতে পাইনি। আবার বলুন।",
    "no-match": "কিছু শুনতে পাইনি। আবার বলুন।",
    permission: "মাইক ব্যবহারের অনুমতি দেওয়া নেই।",
    busy: "মাইক এখন অন্য কাজে ব্যস্ত। একটু পরে আবার চেষ্টা করুন।",
    audio: "মাইক এখন অন্য কাজে ব্যস্ত। একটু পরে আবার চেষ্টা করুন।",
    language: "ফোনটি এখন এই ভাষার কথা বুঝতে পারছে না।",
    server: "ফোনের কথা বোঝার সেবা এখন সাড়া দিচ্ছে না। একটু পরে আবার চেষ্টা করুন।",
    client: "কথাটা শোনা গেল না। আবার চেষ্টা করুন।",
    unavailable: "এই ফোনে কথা বোঝার সেবা পাওয়া যায়নি।",
  },
};

const EN: SheetWords = {
  title: "Speak",
  close: "Close",
  closeSheet: "Close",
  helpLead: "Press the mic, then speak. For example:",
  examples: ["When is the next prayer", "Open Surah Kahf", "Morning adhkar", "Which way is the qibla"],
  speak: "Speak",
  allExamples: "See everything you can say",
  intro: "It listens only when you press the mic, for a few seconds. Only what you say goes to Google to be turned into text. The app doesn't keep your voice or send it to any server of its own.",
  introYes: "OK, start",
  cancel: "Cancel",
  denied: "The app isn't allowed to use the microphone. In the phone's settings, turn the microphone on in the app's permissions, then press the mic again.",
  openSettings: "Open settings",
  starting: "Starting the mic…",
  listening: "Listening… speak now",
  hearing: "I can hear you",
  stop: "Stop",
  thinking: "Working it out…",
  waiting: (q) => `The question: ${q}`,
  answerHint: "Press a button, or press the mic and say “yes” or “no”.",
  choiceHint: (x) => `Press a button, or press “Say again” and say it, like “${x}”.`,
  firstOne: "the first one",
  yesWord: "yes",
  noVoice: "This phone has no English voice, so the answers are only shown.",
  getVoice: "See how to add a voice",
  heard: (t) => `Heard: “${t}”`,
  again: "Say again",
  typeSearch: "Type to search",
  undo: "Undo",
  undone: "Undone: it is as it was.",
  tryThese: "Try saying:",
  meaningFailed: "The meaning couldn't be read aloud.",
  download: "Download the language to use it without the internet",
  downloading: "The download has started. Once it's done, you can speak without the internet.",
  downloadFailed: "The download couldn't start on this phone.",
  errors: {
    network: "No internet. Understanding speech needs the internet.",
    "no-speech": "I didn't hear anything. Please say it again.",
    "no-match": "I didn't hear anything. Please say it again.",
    permission: "The app isn't allowed to use the microphone.",
    busy: "The microphone is busy with something else. Please try again in a moment.",
    audio: "The microphone is busy with something else. Please try again in a moment.",
    language: "The phone can't understand this language right now.",
    server: "The phone's speech service isn't responding. Please try again in a moment.",
    client: "That couldn't be heard. Please try again.",
    unavailable: "This phone has no speech recognition service.",
  },
};

export const SHEET_WORDS: Record<VoiceLang, SheetWords> = { bn: BN, en: EN };

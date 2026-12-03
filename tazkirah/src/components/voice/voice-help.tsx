"use client";

/**
 * "কী কী বলা যায়" (/voice, the same page in both builds): what can be said to voice control, from the catalog's
 * examples (lib/voice/catalog.ts VOICE_HELP, handed down by the page, so the matching rules stay off it), group by
 * group, each as it is said and in large type, with a word under the few that don't simply happen (asked first;
 * never by voice; about the ayah on the screen). Shown in the language chosen for the voice ("ভয়েসের ভাষা"),
 * the other a tap away. Then the three ways a request is carried out, what happens when it mishears, and the
 * rules it never breaks. In the app, the mic to try it and the way to the voice settings; on the website, that
 * voice control is the Android app's.
 */
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { useAppState } from "@/lib/store";
import { IS_APP } from "@/lib/target";
import type { HelpGroup } from "@/lib/voice/catalog";
import { voicePrefs } from "@/lib/voice/prefs";
import { INTENT_CLASS, type Intent, type VoiceLang } from "@/lib/voice/types";
import { IconChevron } from "../icons";
import { Divider } from "../ornament";

// the mic: the app's only, so its bridge to the phone never loads on the website
const TryVoice = dynamic(() => import("./voice-button").then((m) => m.TryVoice), { ssr: false });

/** The voice settings, in the app (amal.tsx's section "voice"). */
const VOICE_SETTINGS_HREF = "/amal/#voice";

const LANG_LABEL: Record<VoiceLang, string> = { bn: "বাংলায়", en: "English" };

/** A word under an example that doesn't simply happen wherever it is said; null for the rest. */
export function exampleNote(intent: Intent): string | null {
  // "this ayah": the one on the reader's screen, or the one being recited (lib/voice/facts.ts ayahHere)
  if (intent.id === "quran.meaning" || intent.id === "bookmark.this") return "সূরা খোলা থাকলে বা তিলাওয়াত চললে";
  const kind = INTENT_CLASS[intent.id];
  if (kind === "ask") return "আগে জিজ্ঞেস করে নেয়";
  if (kind === "never") return "ভয়েসে হয় না, শুধু পাতাটা খুলে দেয়";
  return null;
}

/** The three ways a request is carried out, each with one example as it is said. */
const KINDS: { title: string; text: string; say: string }[] = [
  {
    title: "সাথে সাথে হয়",
    text: "পাতা খোলা, খোঁজা, তিলাওয়াত চালানো বা থামানো, নামাজে টিক, কাযা থেকে ১ কমানো, লেখা বড়-ছোট, রং বদলানো। কাজটা হয়ে গেলে “ফিরিয়ে নিন” বোতাম থাকে; ভুল হলে এক চাপে আগের মতো হয়।",
    say: "যোহর পড়েছি",
  },
  {
    title: "আগে জিজ্ঞেস করে",
    text: "রিমাইন্ডার কয়েক দিন বন্ধ রাখা, কোনো রিমাইন্ডার বন্ধ বা চালু করা, খতম শুরু করা। “হ্যাঁ” চাপলে, বা মাইক চেপে “হ্যাঁ” (কিংবা কাজটাই, যেমন “বন্ধ রাখো”) বললে তবেই হয়। কিছু না বললে বা অন্য পাতায় গেলে কিছুই বদলায় না। বন্ধ রাখার কারণ কখনো জিজ্ঞেস করে না।",
    say: "তিন দিন নামাজের রিমাইন্ডার বন্ধ রাখো",
  },
  {
    title: "ভয়েসে হয় না",
    text: "সব তথ্য মুছে ফেলা, ব্যাকআপ থেকে ফেরানো, কাযার মোট সংখ্যা লেখা, নামাজের সময়ের নিয়ম বা মাযহাব বদলানো, কিছু শেয়ার করা। বললে অ্যাপ শুধু সেই পাতাটা খুলে দেয়; কাজটা নিজের হাতে করতে হয়।",
    say: "সব তথ্য মুছে দাও",
  },
];

/** What voice control never does, whatever is said. */
const RULES: [lead: string, text: string][] = [
  ["মাইক চাপলেই শুধু শোনে।", "কয়েক সেকেন্ড শুনে নিজেই থেমে যায়। পেছনে চুপচাপ শোনে না, ডেকে চালু করার কোনো শব্দও নেই। “হ্যাঁ” বলতেও আবার মাইক চাপতে হয়।"],
  [
    "দ্বীনের মাসআলার উত্তর নিজে দেয় না।",
    "“…জায়েজ কি না” বা “কীভাবে পড়তে হয়” জিজ্ঞেস করলে অ্যাপ নিজের কোনো উত্তর দেয় না। এ বিষয়ের যাচাই করা হাদিস দেখায়, আর একজন আলেমকে জিজ্ঞেস করতে বলে।",
  ],
  ["আরবি কখনো ফোনের কণ্ঠে পড়া হয় না।", "তিলাওয়াত হয় শুধু আসল ক্বারীর রেকর্ড থেকে। ফোনের কণ্ঠ শুধু বাংলা বা ইংরেজি বলে।"],
  ["কাযার সংখ্যা জোরে বলা হয় না।", "কত বাকি, বা আদৌ বাকি আছে কি না, তা শুধু পর্দায় দেখায়, যেন আশেপাশের কেউ শুনে না ফেলে।"],
  ["যিকির গোনা হয় বোতাম চেপে।", "ভয়েস শুধু গোনার পর্দা খুলে দেয়; গোনা হয় বড় বোতামে চাপ দিয়ে।"],
  ["কণ্ঠ রেখে দেয় না।", "আপনার কথা অ্যাপ রেকর্ড করে রাখে না, নিজের কোনো সার্ভারে পাঠায় না। যতটুকু বলেন, শুধু সেটুকু লেখায় রূপ দিতে ফোনের কথা চেনার সেবার কাছে যায়; বেশিরভাগ ফোনে সেটা Google-এর।"],
];

export function VoiceHelpPage({ help }: { help: Record<VoiceLang, HelpGroup[]> }) {
  const app = useAppState();
  // the app shows the examples in the language chosen for the voice; the website in Bengali
  const chosen: VoiceLang = IS_APP ? voicePrefs(app?.voice).lang : "bn";
  const [picked, setPicked] = useState<VoiceLang | null>(null);
  const langs = (["bn", "en"] as const).filter((l) => (help[l]?.length ?? 0) > 0);
  const lang = picked && langs.includes(picked) ? picked : chosen;
  const groups = help[lang] ?? [];

  return (
    <div className="rise mx-auto max-w-2xl gutter pt-8 pb-10 sm:px-6">
      <h1 className="display text-[2.1rem] text-ink">কী কী বলা যায়</h1>
      <p className="mt-3 leading-8 text-ink-2">
        মাইক বোতাম চাপুন, তারপর স্বাভাবিকভাবে এক বাক্যে বলুন কী চান। হুবহু এই কথাগুলোই বলতে হবে না; একই মানের অন্য কথাও বোঝে, যেমন “আসর কয়টায়?”।
      </p>

      {IS_APP ? (
        <>
          <p className="mt-3 leading-8 text-ink-2">মাইক আছে হোম পেজের নিচে (“বলুন”), খোঁজার ঘরের পাশে আর কুরআন পড়ার পাতায়।</p>
          <div className="mt-5">
            <TryVoice />
          </div>
        </>
      ) : (
        <p className="mt-5 rounded-xl bg-green-wash px-4 py-3 text-[0.95rem] leading-7 text-green">
          মুখে বলে চালানো আছে শুধু তাযকিরাহর Android অ্যাপে। সেখানে মাইক বোতাম চেপে নিচের কথাগুলো বলা যায়।
        </p>
      )}

      {langs.length > 1 && (
        <div role="group" aria-labelledby="say-lang-l" className="mt-8 flex flex-wrap items-center gap-2">
          <span id="say-lang-l" className="mr-1 text-[0.95rem] text-ink-2">
            উদাহরণ
          </span>
          {langs.map((l) => (
            <button key={l} type="button" className="chip" aria-pressed={lang === l} lang={l} onClick={() => setPicked(l)}>
              {LANG_LABEL[l]}
            </button>
          ))}
        </div>
      )}
      {IS_APP && lang !== voicePrefs(app?.voice).lang && (
        <p className="mt-2 text-[0.95rem] leading-7 text-ink-2">
          এগুলো বলতে আগে “ভয়েসের ভাষা” {lang === "en" ? "English" : "বাংলা"} করে নিন।{" "}
          <Link href={VOICE_SETTINGS_HREF} className="link">
            ভয়েসের সেটিংস
          </Link>
        </p>
      )}

      {groups.length > 1 && (
        <nav aria-label="এই পাতায়" className="mt-5 flex flex-wrap gap-2">
          {groups.map((g, i) => (
            <a key={g.title} href={`#say-${i}`} className="chip" lang={lang}>
              {g.title}
            </a>
          ))}
        </nav>
      )}

      {groups.map((g, i) => (
        <section key={g.title} id={`say-${i}`} aria-labelledby={`say-${i}-h`} className="mt-10">
          <h2 id={`say-${i}-h`} className="display text-[1.4rem] text-ink" lang={lang}>
            {g.title}
          </h2>
          <ul className="leaf mt-3 divide-y divide-rule !shadow-none">
            {g.items.map((it) => {
              const note = exampleNote(it.intent);
              return (
                <li key={it.say} className="gutter-5 py-3">
                  <p className="text-[1.2rem] leading-snug font-medium break-words text-ink" lang={lang}>
                    “{it.say}”
                  </p>
                  {note && <p className="mt-1 text-[0.95rem] leading-6 text-ink-3">{note}</p>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <Divider className="my-10" />

      <section aria-labelledby="kinds-h">
        <h2 id="kinds-h" className="display text-[1.4rem] text-ink">
          তিন রকম কাজ
        </h2>
        <p className="mt-1 text-[0.95rem] leading-7 text-ink-3">ভুল শুনে বড় কিছু বদলে গেলে বিপদ, তাই কাজগুলো তিন ভাগে ভাগ করা।</p>
        <div className="mt-4 space-y-3">
          {KINDS.map((k) => (
            <div key={k.title} className="leaf gutter-5 py-4 !shadow-none">
              <h3 className="font-semibold text-ink">{k.title}</h3>
              <p className="mt-1 leading-7 text-ink-2">{k.text}</p>
              <p className="mt-2 text-[1.05rem] font-medium text-ink">যেমন: “{k.say}”</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="mishear-h" className="mt-10">
        <h2 id="mishear-h" className="display text-[1.4rem] text-ink">
          ভুল শুনলে
        </h2>
        <p className="mt-3 leading-8 text-ink-2">
          বানান একটু এদিক-ওদিক হলে অ্যাপ নিজেই বুঝে নেয়। কাছাকাছি দুইটা হলে জিজ্ঞেস করে নেয়, যেমন “সূরা আল-কাহফ (১৮)” না “সূরা ক্বাফ (৫০)”। একদম না বুঝলে কিছুই করে না, কয়েকটা পরামর্শ দেখায়। বড় কোনো কাজ আন্দাজে কখনো করে না।
        </p>
      </section>

      <section aria-labelledby="rules-h" className="mt-10">
        <h2 id="rules-h" className="display text-[1.4rem] text-ink">
          যে নিয়ম কখনো ভাঙে না
        </h2>
        <ul className="mt-4 space-y-4">
          {RULES.map(([lead, text]) => (
            <li key={lead} className="leading-8 text-ink-2">
              <strong className="font-semibold text-ink">{lead}</strong> {text}
            </li>
          ))}
        </ul>
      </section>

      {IS_APP && (
        <section aria-labelledby="voice-set-h" className="mt-10">
          <h2 id="voice-set-h" className="display text-[1.4rem] text-ink">
            উত্তর মুখে না শুনতে চাইলে
          </h2>
          <p className="mt-3 leading-8 text-ink-2">আমল পাতার “ভয়েস” অংশে “উত্তর মুখে বলুন” বন্ধ করুন; তখন উত্তর শুধু পর্দায় দেখাবে। ভয়েসের ভাষাও সেখানে বদলানো যায়।</p>
          <Link href={VOICE_SETTINGS_HREF} className="leaf mt-4 flex min-h-14 items-center justify-between gap-4 gutter-5 py-3 !shadow-none transition hover:!border-rule-strong">
            <span className="font-medium text-ink">ভয়েসের সেটিংস</span>
            <IconChevron size={18} className="shrink-0 text-ink-3" />
          </Link>
        </section>
      )}
    </div>
  );
}

"use client";

/**
 * আমল's "ভয়েস" section (the Android app only): "উত্তর মুখে বলুন" and "ভয়েসের ভাষা" (store.ts setVoice; a change
 * shows the page's "আগের মতো করুন" bar, as undo.ts compares `voice`), then what this phone can do for that
 * language: hear speech at all (without a recognition service the mic buttons don't show), hear it without the
 * internet (or download the language for that), say the answers aloud (without a voice for the language they are
 * only shown; for Bengali, Google's voice is offered as the reminders' audio card offers it), and the microphone
 * once refused for good. Asked again when the language changes and when the app comes back to the front (a
 * language pack, a voice or the permission may have been seen to meanwhile). Then the way to "কী কী বলা যায়"
 * and what is heard and where it goes.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import type { PermissionState } from "@capacitor/core";
import { setVoice, type AppState } from "@/lib/store";
import { answerVoices, downloadOffline, micPermission, openAppSettings, voiceSupport, type VoiceSupport } from "@/lib/voice-native";
import { RECOGNITION_TAG, voicePrefs } from "@/lib/voice/prefs";
import { VOICE_HELP_HREF } from "@/lib/voice/plan-hrefs";
import type { VoiceLang } from "@/lib/voice/types";
import { IconChevron } from "../icons";
import { useJumpTarget } from "../jump-target";
import { useBengaliVoice } from "../listen";

/** What is heard, and where it goes. */
const VOICE_PRIVACY =
  "মাইক বোতাম চাপলেই শুধু শোনে। যতটুকু বলেন, শুধু সেটুকু লেখায় রূপ দিতে ফোনের কথা চেনার সেবার কাছে যায়; বেশিরভাগ ফোনে সেটা Google-এর (ভাষাটা ফোনে নামানো থাকলে কথা ফোনেই থাকে)। অ্যাপ আপনার কণ্ঠ রাখে না, নিজের কোনো সার্ভারে পাঠায় না।";

const LANGS: { id: VoiceLang; label: string }[] = [
  { id: "bn", label: "বাংলা" },
  { id: "en", label: "English" },
];

/** What the phone said about the language: null where it couldn't be told. */
type Phone = { support: VoiceSupport | null; voices: { bn: boolean; en: boolean } | null; mic: PermissionState | null };

/** What this phone can do for `lang`; undefined until it has answered for that language (never an older one's). */
function usePhone(lang: VoiceLang): Phone | undefined {
  const [known, setKnown] = useState<{ lang: VoiceLang; phone: Phone } | null>(null);
  useEffect(() => {
    let alive = true;
    const ask = () =>
      void Promise.all([voiceSupport(RECOGNITION_TAG[lang]), answerVoices(), micPermission()]).then(([support, voices, mic]) => {
        if (alive) setKnown({ lang, phone: { support, voices, mic } });
      });
    ask();
    const back = () => {
      if (document.visibilityState === "visible") ask();
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", back);
    };
  }, [lang]);
  return known?.lang === lang ? known.phone : undefined;
}

const SUB = "text-[0.95rem] leading-6 text-ink-3";
/** A button whose words may take two lines at a large font. */
const WIDE_BTN = "btn btn-quiet mt-2.5 py-2 text-center";

export function VoiceSettings({ app }: { app: AppState }) {
  const { speak, lang } = voicePrefs(app.voice);
  const phone = usePhone(lang);
  // a jump here ("/amal/#voice", from the help page) stays in view while the cards above it load
  useJumpTarget("voice", true);

  return (
    <div className="space-y-5">
      <button
        type="button"
        role="switch"
        aria-checked={speak}
        onClick={() => setVoice({ speak: !speak })}
        className="flex min-h-12 w-full items-center justify-between gap-4 text-left"
      >
        <span>
          <span className="block font-medium text-ink">উত্তর মুখে বলুন</span>
          <span className={SUB}>বন্ধ থাকলে উত্তর শুধু পর্দায় দেখাবে, কিছু বলবে না। মসজিদে বা লোকজনের মাঝে কাজে লাগে।</span>
        </span>
        <span className="switch shrink-0" aria-checked={speak} />
      </button>

      <div>
        <p id="voice-lang-l" className="eyebrow mb-1.5">
          ভয়েসের ভাষা
        </p>
        <div role="group" aria-labelledby="voice-lang-l" className="flex flex-wrap gap-2">
          {LANGS.map((l) => (
            <button key={l.id} type="button" className="chip" aria-pressed={lang === l.id} lang={l.id} onClick={() => setVoice({ lang: l.id })}>
              {l.label}
            </button>
          ))}
        </div>
        <p className={`mt-1.5 ${SUB}`}>এই ভাষায় বলবেন, উত্তরও এই ভাষায় আসবে। পাতাগুলো বাংলাতেই থাকবে।</p>
      </div>

      {phone && <PhoneLines key={lang} phone={phone} lang={lang} speak={speak} />}

      <Link href={VOICE_HELP_HREF} className="leaf flex min-h-14 items-center justify-between gap-4 gutter py-3 !shadow-none transition hover:!border-rule-strong">
        <span>
          <span className="block font-medium text-ink">কী কী বলা যায়</span>
          <span className="block text-[0.95rem] text-ink-3">সব কথার উদাহরণ, ভাগ করে</span>
        </span>
        <IconChevron size={18} className="shrink-0 text-ink-3" />
      </Link>

      <p className={SUB}>{VOICE_PRIVACY}</p>
    </div>
  );
}

/**
 * The phone's lines for the language chosen: hearing it (and its download), the microphone, and the answers'
 * voice. Keyed by the language, so a download asked for one language says nothing under the other.
 */
function PhoneLines({ phone, lang, speak }: { phone: Phone; lang: VoiceLang; speak: boolean }) {
  const [download, setDownload] = useState<"asking" | "started" | "failed" | null>(null);
  const { support, voices, mic } = phone;

  // without a recognition service (or with one that couldn't be asked) the mic buttons don't show (open.ts): only that is said
  if (!support?.recognizer) {
    return <p className="sunk gutter py-3 text-[0.95rem] leading-7 text-ink-2">এই ফোনে কথা চেনার ব্যবস্থা নেই, তাই মাইক বোতাম দেখা যাবে না।</p>;
  }

  const getPack = async () => {
    setDownload("asking");
    setDownload((await downloadOffline(RECOGNITION_TAG[lang])) ? "started" : "failed");
  };

  return (
    <div className="space-y-3">
      <div className="sunk gutter py-3 text-[0.95rem] leading-7 text-ink-2">
        {support.offline === "installed" ? (
          <p>ইন্টারনেট ছাড়াও চলবে।</p>
        ) : (
          <>
            <p>ভয়েস বুঝতে ইন্টারনেট লাগে।</p>
            {support.offline === "available" && (
              <>
                <button type="button" className={WIDE_BTN} disabled={download === "asking"} onClick={() => void getPack()}>
                  ইন্টারনেট ছাড়া চালাতে ভাষাটা নামিয়ে নিন
                </button>
                <p role="status" className="mt-1.5">
                  {download === "started"
                    ? "নামানো শুরু হয়েছে। শেষ হলে ইন্টারনেট ছাড়াও চলবে।"
                    : download === "failed"
                      ? "এখন নামানো গেল না। পরে আবার চেষ্টা করুন।"
                      : ""}
                </p>
              </>
            )}
          </>
        )}
      </div>

      {/* refused for good: only the phone's settings can give it now (a first refusal is asked again at the mic) */}
      {mic === "denied" && (
        <div className="rounded-xl bg-madder-wash gutter py-3 text-[0.95rem] leading-7 text-madder">
          <p>মাইক্রোফোনের অনুমতি বন্ধ আছে, তাই মাইক বোতাম কাজ করবে না। ফোনের সেটিংসে তাযকিরাহ-র অনুমতিতে মাইক্রোফোন চালু করুন।</p>
          <button type="button" className={`${WIDE_BTN} !border-madder/40 !text-madder`} onClick={openAppSettings}>
            ফোনের সেটিংস খুলুন
          </button>
        </div>
      )}

      {speak && voices && !voices[lang] && (lang === "bn" ? <NoBengaliVoice /> : <NoEnglishVoice />)}
    </div>
  );
}

/** No Bengali voice for the answers: Google's, as the reminders' audio card offers it (recitation-native.ts installBengaliVoice). */
function NoBengaliVoice() {
  const status = useBengaliVoice();
  const [hint, setHint] = useState(false);
  // without Google's speech engine on the phone, the button opens it in the Play Store
  const google = status?.google ?? true;
  return (
    <div className="rounded-xl bg-madder-wash gutter py-3 text-[0.95rem] leading-7 text-madder">
      <p>
        {google
          ? "এই ফোনে এখনো বাংলা কণ্ঠ নেই, তাই উত্তর শুধু পর্দায় দেখাবে। Google-এর “Speech Services”-এ বাংলা (Bangladesh) ভয়েস ডাউনলোড করে নিলেই মুখেও বলবে।"
          : "বাংলায় উত্তর শুনতে Google-এর “Speech Services” লাগবে। Play Store থেকে সেটি ইনস্টল বা চালু করে বাংলা (Bangladesh) ভয়েস ডাউনলোড করুন। ততক্ষণ উত্তর শুধু পর্দায় দেখাবে।"}
      </p>
      <button
        type="button"
        className={`${WIDE_BTN} !border-madder/40 !text-madder`}
        onClick={() =>
          void import("@/lib/recitation-native")
            .then((m) => m.installBengaliVoice())
            .then((opened) => setHint(!opened))
            .catch(() => setHint(true))
        }
      >
        {google ? "বাংলা কণ্ঠ ডাউনলোড করুন" : "Speech Services খুলুন"}
      </button>
      {hint && <p className="mt-2">ফোনের সেটিংসে “Text-to-speech” খুলে দেখুন।</p>}
    </div>
  );
}

function NoEnglishVoice() {
  return (
    <p className="rounded-xl bg-madder-wash gutter py-3 text-[0.95rem] leading-7 text-madder">
      এই ফোনে ইংরেজি কণ্ঠ নেই, তাই উত্তর শুধু পর্দায় দেখাবে। ফোনের সেটিংসে “Text-to-speech” খুলে ইংরেজি ভয়েস নামিয়ে নিন।
    </p>
  );
}

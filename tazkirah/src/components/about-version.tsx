"use client";

/**
 * About's "সংস্করণ": the version (in the app the installed one, as Android has it; on the website the one built,
 * from package.json), what this version brings, and in the app a way to its Play Store page to look for an
 * update. Nothing looks for updates by itself, and nothing is fetched for it.
 */
import { useEffect, useState } from "react";
import { IS_APP } from "@/lib/target";
import { bn } from "@/lib/bn";

/** This version's new things, a plain line each; `app`: only in the Android app. Checked at each release. */
const WHATS_NEW: { line: string; app?: boolean }[] = [
  { line: "হোম স্ক্রিনের উইজেট: পরের নামাজ, কত সময় বাকি আর আজকের তারিখ।", app: true },
  { line: "কুরআন খতমের পরিকল্পনা: পারা ধরে, ৩০ বা ৬০ দিনে বা নিজের বেছে নেওয়া তারিখে।" },
  { line: "কিবলার দিক, বাছাই করা এলাকা থেকে; ফোনে কম্পাস থাকলে তা দিয়েও।" },
  { line: "আয়াত, হাদিস ও দোয়া লেখা বা ছবি হিসেবে শেয়ার করা যায়, উৎস ও মানসহ।" },
  { line: "বুখারী ও মুসলিমে বাংলা বইয়ের নম্বর (আধুনিক প্রকাশনী, ইসলামিক ফাউন্ডেশন); সেই নম্বর লিখেও খোঁজা যায়।" },
  { line: "খোঁজায় এই অ্যাপের যাচাই করা পাঠ আগে আসে; বানান একটু ভুল হলেও কাছাকাছি ফল আসে।" },
  { line: "কোথাও পাওয়া হাদিস বা আয়াতের লেখা খোঁজার ঘরে বসালে মিলিয়ে দেখায়, এই অ্যাপের সংগ্রহে কোন পাঠে তা আছে।" },
  { line: "গোপনীয়তা নীতি, আলাদা পাতায়।" },
];

export function AboutVersion({ webVersion }: { webVersion: string }) {
  // in the app, none until Android answers: the website's number isn't the app's
  const [version, setVersion] = useState<string | null>(IS_APP ? null : webVersion);
  const [storeFailed, setStoreFailed] = useState(false);
  useEffect(() => {
    if (!IS_APP) return;
    let live = true;
    import("@capacitor/app")
      .then(({ App }) => App.getInfo())
      .then((info) => {
        if (live && info.version) setVersion(info.version);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const openStore = async () => {
    const { openStorePage } = await import("@/lib/store-page");
    setStoreFailed(!(await openStorePage()));
  };

  return (
    <section aria-labelledby="version">
      <h2 id="version" className="display text-[1.4rem]">
        সংস্করণ{version ? ` ${bn(version)}` : ""}
      </h2>
      <h3 className="eyebrow mt-4">এই সংস্করণে নতুন</h3>
      <ul className="mt-2 list-disc space-y-2 pl-5 leading-7 text-ink-2">
        {WHATS_NEW.filter((n) => IS_APP || !n.app).map((n) => (
          <li key={n.line}>{n.line}</li>
        ))}
      </ul>
      {IS_APP && (
        <div className="mt-5">
          <button type="button" className="btn btn-quiet" onClick={() => void openStore()}>
            Play Store-এ আপডেট দেখুন
          </button>
          {storeFailed && (
            <p role="status" className="mt-2 text-[0.95rem] text-ink-3">
              Play Store খোলা গেল না।
            </p>
          )}
        </div>
      )}
    </section>
  );
}

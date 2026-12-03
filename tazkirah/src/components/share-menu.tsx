"use client";

/**
 * The one "শেয়ার" button for a passage (search ৯), the same on reminder pages, hadith pages, the Quran
 * reader's ayahs and the dua cards: it opens a sheet with "লেখা হিসেবে" (the text: lib/share.ts) and "ছবি
 * হিসেবে" (a picture of it: lib/share-image.ts; never for a narration a grader rules out: pictureAllowed).
 * Neither adds anything to the passage, nor a link.
 */
import { useRef, useState } from "react";
import { fromBnDigits } from "@/lib/bn";
import { pictureAllowed, shareImagesOut, shareText, shareTextOut, type ShareOutcome, type SharePassage } from "@/lib/share";
import { IconClose, IconShare } from "./icons";

/** A small text button, 48px tall, as client-bits.tsx PILL. */
const PILL = "inline-flex min-h-12 items-center gap-1.5 rounded-full px-3 text-[0.95rem] text-ink-2 transition hover:bg-paper-sunk hover:text-ink";
const OPTION =
  "flex min-h-14 w-full items-center justify-center rounded-xl border border-rule bg-paper px-4 text-[1.05rem] font-medium text-ink transition hover:border-rule-strong disabled:opacity-60";

/** "tazkirah-2-255": the citation's numbers in a plain name (some browsers drop a download's Bengali name). */
const fileName = (citation: string) => ["tazkirah", ...(citation.match(/[0-9০-৯]+/g) ?? []).map(fromBnDigits)].join("-");

const SAID: Partial<Record<ShareOutcome, string>> = {
  copied: "শেয়ার করার সুযোগ নেই, লেখাটি কপি হয়েছে",
  saved: "ছবি সেভ হয়েছে",
  failed: "শেয়ার করা যায়নি",
};

export function ShareMenu({
  passage,
  className = PILL,
  label,
}: {
  /** The passage as the page shows it now (a function: read when it is shared, in the translation then shown). */
  passage: SharePassage | (() => SharePassage);
  className?: string;
  /** For TalkBack, when the button sits among others ("আয়াত ৫ শেয়ার"). */
  label?: string;
}) {
  const sheet = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const get = () => (typeof passage === "function" ? passage() : passage);
  const picture = pictureAllowed(get());
  const close = () => sheet.current?.close();
  const tell = (o: ShareOutcome) => {
    const s = SAID[o];
    if (!s) return;
    setSaid(s);
    setTimeout(() => setSaid(null), 2500);
  };

  const asText = async () => {
    close();
    tell(await shareTextOut(shareText(get())));
  };

  const asImage = async () => {
    setBusy(true);
    setNote(null);
    try {
      const { passageImages } = await import("@/lib/share-image");
      const p = get();
      const images = await passageImages(p);
      if (!images) {
        // never a picture with the text cut: the text instead
        setNote("লেখাটি ছবির জন্য অনেক বড়। লেখা হিসেবে শেয়ার করুন।");
        return;
      }
      close();
      tell(await shareImagesOut(images, fileName(p.citation)));
    } catch {
      setNote("ছবি তৈরি করা যায়নি। লেখা হিসেবে শেয়ার করুন।");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className={className}
        aria-haspopup="dialog"
        aria-label={label}
        onClick={() => {
          setNote(null);
          const d = sheet.current;
          if (d && !d.open) d.showModal();
        }}
      >
        <IconShare size={15} />
        শেয়ার
      </button>
      {said && (
        <span role="status" className="text-[0.95rem] text-ink-3">
          {said}
        </span>
      )}
      <dialog
        ref={sheet}
        aria-label="শেয়ার করুন"
        onClick={(e) => {
          if (e.target === e.currentTarget) close(); // the dimmed page around the sheet
        }}
        className="mx-auto mt-auto mb-0 max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-b-0 border-rule bg-leaf p-0 text-ink shadow-xl backdrop:bg-[rgb(0_0_0/0.25)]"
      >
        <div className="px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between">
            <h2 className="text-[1.05rem] font-semibold">শেয়ার করুন</h2>
            <button
              type="button"
              onClick={close}
              className="-mr-2 inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-full px-3 text-[0.95rem] font-medium text-ink-2 transition hover:bg-paper-sunk hover:text-ink"
            >
              <IconClose size={18} /> বন্ধ
            </button>
          </div>
          <div className="mt-3 grid gap-2">
            <button type="button" className={OPTION} onClick={asText} disabled={busy}>
              লেখা হিসেবে
            </button>
            {picture && (
              <button type="button" className={OPTION} onClick={asImage} disabled={busy} aria-busy={busy}>
                {busy ? "ছবি তৈরি হচ্ছে…" : "ছবি হিসেবে"}
              </button>
            )}
          </div>
          {note && (
            <p role="status" className="mt-3 text-[0.95rem] leading-7 text-ink-2">
              {note}
            </p>
          )}
        </div>
      </dialog>
    </>
  );
}

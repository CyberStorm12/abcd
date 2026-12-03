/**
 * Sharing an ayah, a hadith or a dua (search ৯), the same everywhere a passage is shown: as text (its Arabic
 * and Bengali exactly as the page shows them, and the citation with the hadith's grade or the ayah's
 * translation; nothing added, no link) or as a picture of it (share-image.ts), never for a narration a
 * grader rules out. In the app through Android's share sheet (the picture as a file: PhoneCare.shareImages);
 * on the web through the browser's, else copied, or the picture saved.
 */
import { IS_APP } from "./target";

// the passage and its text (pure, for server-rendered pages too): share-text.ts
export { pictureAllowed, shareCitation, shareText, type SharePassage } from "./share-text";

/** What happened: shared (or the sheet opened), copied (no sheet), saved (the picture downloaded), or not. */
export type ShareOutcome = "shared" | "copied" | "saved" | "cancelled" | "failed";

const cancelled = (e: unknown) => /cancel|abort|in progress/i.test(e instanceof Error ? `${e.name} ${e.message}` : String(e));

async function copy(text: string): Promise<ShareOutcome> {
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}

/** The text through the share sheet; where there is none, copied. */
export async function shareTextOut(text: string): Promise<ShareOutcome> {
  if (IS_APP) {
    try {
      const { Share } = await import("@capacitor/share");
      await Share.share({ text, dialogTitle: "শেয়ার করুন" });
      return "shared";
    } catch (e) {
      // closing the sheet rejects too ("Share canceled"); copy only when there was no sheet
      return cancelled(e) ? "cancelled" : copy(text);
    }
  }
  try {
    if (typeof navigator.share === "function") {
      await navigator.share({ text });
      return "shared";
    }
  } catch (e) {
    if (cancelled(e)) return "cancelled";
  }
  return copy(text);
}

const toBase64 = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });

/**
 * The pictures (PNG) through the share sheet: in the app as files Android hands on; on the web as files
 * where the browser can share them, else saved (downloaded) one by one.
 */
export async function shareImagesOut(images: Blob[], name = "tazkirah"): Promise<ShareOutcome> {
  if (!images.length) return "failed";
  if (IS_APP) {
    try {
      const { shareImages } = await import("./phone-care");
      const data = await Promise.all(images.map(toBase64));
      return (await shareImages(data)) ? "shared" : "failed";
    } catch {
      return "failed";
    }
  }
  const files = images.map((b, i) => new File([b], `${name}${images.length > 1 ? `-${i + 1}` : ""}.png`, { type: "image/png" }));
  try {
    if (typeof navigator.canShare === "function" && navigator.canShare({ files })) {
      await navigator.share({ files });
      return "shared";
    }
  } catch (e) {
    if (cancelled(e)) return "cancelled";
  }
  try {
    for (const f of files) {
      const url = URL.createObjectURL(f);
      const a = document.createElement("a");
      a.href = url;
      a.download = f.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }
    return "saved";
  } catch {
    return "failed";
  }
}

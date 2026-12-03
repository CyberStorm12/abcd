"use client";

/**
 * "ব্যাকআপ" (lib/backup.ts makes and checks the file, lib/backup-io.ts saves and opens it): on আমল, a file of
 * the person's own state to keep and a way to bring one back; on the setup's first screen (a first run),
 * "আগের ফোনের ব্যাকআপ আছে?". A file is read and checked whole before anything changes; what it holds is
 * shown, and the person is asked before it replaces what is here. After it, the reminders are arranged again
 * (on the website, the server's copy sent again) as after any change, and whether everything works is shown.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { getAppState, update, useAppState } from "@/lib/store";
import { IS_APP } from "@/lib/target";
import { bn, bnClock } from "@/lib/bn";
import { gregorianLabel } from "@/lib/hijri";
import { BACKUP_ERRORS, backupName, backupPreview, makeBackup, readBackup, restoredState, type Backup } from "@/lib/backup";
import { pickBackupFile, saveBackupFile } from "@/lib/backup-io";
import { RESTORED_KEY } from "./status-page";

/** "৩ ডিসেম্বর ২০২৬, বিকাল ৩:৩৫": when a backup was made, where the user lives. */
function madeAt(d: Date, tz?: string): string {
  let zone = tz;
  try {
    zone ??= Intl.DateTimeFormat().resolvedOptions().timeZone;
    return `${gregorianLabel(d, zone ?? "UTC")}, ${bnClock(d, zone)}`;
  } catch {
    return `${gregorianLabel(d, "UTC")}, ${bnClock(d, "UTC")}`;
  }
}

/**
 * "ব্যাকআপ থেকে ফেরত আনুন": a file picked, read and checked, what it holds shown, and only on "হ্যাঁ" put in place
 * of this device's. A file that isn't a backup, or is damaged, changes nothing, and that is said.
 */
function Restore({ onRestored }: { onRestored: () => void }) {
  const app = useAppState();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<Backup | null>(null);

  const pick = async () => {
    setError(null);
    setFound(null);
    // the app's picker always answers; a browser may never say its picker was closed without a file (Safari
    // before 16.4, Chrome before 113), so on the website the button is never held waiting for it
    if (IS_APP) setBusy(true);
    try {
      const r = await pickBackupFile();
      if (r === "cancelled") return;
      if (r === "large" || r === "failed") {
        setError(BACKUP_ERRORS[r === "large" ? "large" : "unreadable"]);
        return;
      }
      const read = readBackup(r.text);
      if (read.ok) setFound(read.backup);
      else setError(BACKUP_ERRORS[read.error]);
    } finally {
      setBusy(false);
    }
  };

  const restore = () => {
    if (!found) return;
    // with sync: the reminders are arranged again (the app), the server gets the settings (the website, once set up)
    update((s) => restoredState(s, found), { sync: true });
    setFound(null);
    onRestored();
  };

  const p = found ? backupPreview(found) : null;
  return (
    <div>
      <button type="button" className="btn btn-quiet" onClick={() => void pick()} disabled={busy}>
        {busy ? "খোলা হচ্ছে…" : "ব্যাকআপ থেকে ফেরত আনুন"}
      </button>
      {error && (
        <p role="alert" className="mt-3 rounded-xl bg-madder-wash px-4 py-3 text-[0.95rem] leading-6 text-madder">
          {error}
        </p>
      )}
      {found && p && (
        <div className="mt-3 rounded-xl bg-paper-sunk p-4" role="group" aria-labelledby="restore-q">
          <p id="restore-q" className="font-semibold text-ink">
            এই ব্যাকআপ ফেরত আনবেন?
          </p>
          <ul className="mt-2 space-y-1 text-[0.95rem] leading-6 text-ink-2">
            <li>তৈরি: {madeAt(p.date, found.state.settings?.place?.tz ?? app?.settings.place?.tz)}</li>
            <li>এলাকা: {p.place ?? "বেছে নেওয়া হয়নি"}</li>
            <li>আমল: {bn(p.deeds)}টি</li>
            <li>বুকমার্ক: {bn(p.bookmarks)}টি</li>
          </ul>
          {app?.onboarded && (
            <p className="mt-3 text-[0.95rem] leading-6 text-madder">
              {IS_APP ? "এই ফোনে এখন যা আছে" : "এই ডিভাইসে এখন যা আছে"} (আমল, সেটিংস, বুকমার্ক, নামাজ ও কাযার হিসাব), তার জায়গায় ব্যাকআপেরটা বসবে।
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" className="btn btn-primary" onClick={restore}>
              হ্যাঁ, ফেরত আনুন
            </button>
            {/* focus comes here, the safe choice, when the question opens */}
            <button type="button" className="btn btn-quiet" onClick={() => setFound(null)} autoFocus>
              বাতিল
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** আমল's "ব্যাকআপ": save a file, or bring one back (then the status page, to see that everything works). */
export function BackupCard() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async () => {
    setNote(null);
    setBusy(true);
    const s = getAppState();
    const now = new Date();
    const name = backupName(now, s.settings.place?.tz);
    const r = await saveBackupFile(name, makeBackup(s, now));
    setBusy(false);
    if (r === "saved") setNote({ ok: true, text: IS_APP ? `“${name}” ফাইলটি রাখা হয়েছে।` : `“${name}” ফাইলটি ডাউনলোড হচ্ছে।` });
    else if (r === "failed") setNote({ ok: false, text: "ফাইলটি রাখা যায়নি, আবার চেষ্টা করুন।" });
  };

  const restored = () => {
    try {
      sessionStorage.setItem(RESTORED_KEY, "1");
    } catch {
      /* the page just doesn't say it */
    }
    router.push("/status");
  };

  return (
    <div className="space-y-4">
      <p className="text-[0.95rem] leading-6 text-ink-3">
        আমল, এলাকা, সেটিংস, বুকমার্ক আর নামাজ ও কাযার হিসাব একটি ফাইলে থাকবে; নতুন {IS_APP ? "ফোনে" : "ডিভাইসে"} সেই ফাইল থেকে সব ফেরত আনা যাবে।
        {IS_APP && " ফোন হারালেও যেন থাকে, ফাইলটি Google Drive-এ রাখুন।"}
      </p>
      <div>
        <button type="button" className="btn btn-quiet" onClick={() => void save()} disabled={busy}>
          ব্যাকআপ ফাইল রাখুন
        </button>
        {note && (
          <p role="status" className={`mt-2 text-[0.95rem] leading-6 [overflow-wrap:anywhere] ${note.ok ? "text-ink-2" : "text-madder"}`}>
            {note.text}
          </p>
        )}
      </div>
      <Restore onRestored={restored} />
    </div>
  );
}

/** The setup's first screen, on a first run: a backup brought back skips the choosing (then the status page). */
export function RestoreOffer({ onRestored }: { onRestored: () => void }) {
  return (
    <div className="sunk gutter py-4">
      <p className="mb-2 font-medium text-ink">{IS_APP ? "আগের ফোনের ব্যাকআপ আছে?" : "আগের ব্যাকআপ ফাইল আছে?"}</p>
      <Restore onRestored={onRestored} />
    </div>
  );
}

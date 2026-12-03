"use client";

/**
 * Saving the backup file and picking one to read (backup.ts makes and reads the text). In the app,
 * Android's own pages (android/.../BackupPlugin.java): "save as" for a new file wherever the user
 * chooses (the phone, Google Drive, a memory card) and "open" for one file, so the app touches nothing
 * else and needs no storage permission. On the website: a download, and the browser's file picker.
 */
import { registerPlugin } from "@capacitor/core";
import { IS_APP } from "./target";
import { BACKUP_MAX_BYTES } from "./backup";

interface BackupPlugin {
  /** Asks where to save `name` and writes `text` there; `saved` false when the user turned back. */
  save(options: { name: string; text: string }): Promise<{ saved: boolean }>;
  /** Asks for a file and reads it; no `text` when the user turned back, `large` when it is far too big for a backup. */
  open(): Promise<{ text?: string; large?: boolean }>;
}

const Native = registerPlugin<BackupPlugin>("Backup");

export type Saved = "saved" | "cancelled" | "failed";

export async function saveBackupFile(name: string, text: string): Promise<Saved> {
  if (IS_APP) {
    try {
      return (await Native.save({ name, text })).saved ? "saved" : "cancelled";
    } catch {
      return "failed";
    }
  }
  try {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return "saved";
  } catch {
    return "failed";
  }
}

export type Picked = { text: string } | "cancelled" | "large" | "failed";

/** The website's picker last opened, until it answers: a new one settles it as turned back. */
let waiting: ((r: Picked) => void) | null = null;

export async function pickBackupFile(): Promise<Picked> {
  if (IS_APP) {
    try {
      const r = await Native.open();
      return r.large ? "large" : typeof r.text === "string" ? { text: r.text } : "cancelled";
    } catch {
      return "failed";
    }
  }
  return new Promise<Picked>((resolve) => {
    waiting?.("cancelled");
    const input = document.createElement("input");
    input.type = "file";
    // phones' file pickers often know a .json file as plain text, or as nothing
    input.accept = ".json,application/json,text/plain";
    input.style.display = "none";
    let settled = false;
    const done = (r: Picked) => {
      if (settled) return;
      settled = true;
      if (waiting === done) waiting = null;
      input.remove();
      resolve(r);
    };
    waiting = done;
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) return done("cancelled");
      if (file.size > BACKUP_MAX_BYTES) return done("large");
      // FileReader rather than file.text(): older browsers have only this
      const reader = new FileReader();
      reader.onload = () => done(typeof reader.result === "string" ? { text: reader.result } : "failed");
      reader.onerror = () => done("failed");
      reader.readAsText(file);
    });
    // where the browser says so (most do now). Where it doesn't (Safari before 16.4, Chrome before 113), a picker
    // closed without a file never answers: the button isn't held busy for it on the website (backup-ui.tsx), and
    // the next pick settles it. No guess from the window's focus: a file still coming from Drive would be lost.
    input.addEventListener("cancel", () => done("cancelled"));
    document.body.appendChild(input);
    input.click();
  });
}

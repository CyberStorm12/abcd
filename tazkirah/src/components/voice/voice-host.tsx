"use client";

/**
 * Voice control in the app shell (the Android app, once the setup is done): the opener the mic buttons call
 * (open.ts), and "/?voice=1", the link the home-screen widget's mic and the app icon's "ভয়েসে বলুন" open the
 * app with, which opens the sheet listening (on the home, as it opens there) and is then taken off the link.
 *
 * The sheet and what it needs (understanding, the answers) load only at the first opening, so they cost the pages
 * nothing until the mic is pressed.
 */
import dynamic from "next/dynamic";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { setVoiceOpener, type VoiceOpen } from "./open";
import { pageAt, withoutVoice } from "./sheet-logic";
import type { VoiceRequest } from "./voice-session";

const VoiceSession = dynamic(() => import("./voice-session"), { ssr: false });

/** "/?voice=1": the sheet opened listening, and the ask taken off the link (Back or a reload won't open it again). */
function VoiceLink({ onAsk }: { onAsk: (o: VoiceOpen) => void }) {
  const params = useSearchParams();
  const pathname = usePathname();
  const asked = params.get("voice") === "1";
  useEffect(() => {
    if (!asked) return;
    try {
      const { pathname: path, search, hash } = window.location;
      window.history.replaceState(null, "", withoutVoice(path, search, hash));
    } catch {
      /* history unavailable: the sheet still opens */
    }
    onAsk({ page: pageAt(pathname, false), listen: true });
  }, [asked, pathname, onAsk]);
  return null;
}

export function VoiceHost() {
  const [request, setRequest] = useState<VoiceRequest | null>(null);
  const count = useRef(0);
  const ask = useCallback((o: VoiceOpen) => setRequest({ o, n: ++count.current }), []);

  useEffect(() => {
    setVoiceOpener(ask);
    return () => setVoiceOpener(null);
  }, [ask]);

  return (
    <>
      {/* reading the link's query needs its own boundary (Next.js useSearchParams) */}
      <Suspense fallback={null}>
        <VoiceLink onAsk={ask} />
      </Suspense>
      {request && <VoiceSession request={request} />}
    </>
  );
}

"use client";

/**
 * কিবলার দিক (search ১০), the same page in both builds: from the place chosen in the settings (the phone's
 * location is never asked for) the shortest-path bearing to the Kaaba in degrees and plain words
 * (lib/qibla.ts), and, where there is a compass, a dial that turns with the phone. In the app the phone's own
 * sensor, turned to true north with Android's model of the Earth's field (PhoneCare: followHeading,
 * declinationAt); on the web, and in the app if that fails, the browser's absolute orientation where it has
 * one (magnetic, turned to true north with the World Magnetic Model: lib/declination.ts); else the bearing
 * alone, on a dial with north at the top. What it says in words: lib/qibla.ts compassWords.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { bn } from "@/lib/bn";
import { magneticDeclination } from "@/lib/declination";
import { type CompassReading, NEAR_KAABA_KM, compassWords, degreesBn, directionWords, kaabaDistanceKm, qiblaBearing, turnFrom } from "@/lib/qibla";
import { useAppState } from "@/lib/store";
import { IS_APP } from "@/lib/target";

/** The settings' place (the same anchor today.tsx and ramadan.tsx open). */
const PLACE_HREF = "/amal#location";

type Compass = CompassReading;

type DeviceOrientationAbs = DeviceOrientationEvent & { webkitCompassHeading?: number };

/** The screen's own turn (landscape), so the heading is the screen's top. */
function screenAngle(): number {
  const a = typeof screen !== "undefined" ? screen.orientation?.angle : undefined;
  if (typeof a === "number") return a;
  const old = (window as unknown as { orientation?: number }).orientation;
  return typeof old === "number" ? old : 0;
}

/**
 * The phone's heading while the page is open: "looking" for a moment, then the compass or "none". The dial
 * follows smoothly (a short step towards each new reading on every frame).
 */
function useCompass(place: { lat: number; lng: number } | null): Compass | "looking" | "none" {
  const [state, setState] = useState<Compass | "looking" | "none">("looking");
  const lat = place?.lat;
  const lng = place?.lng;

  useEffect(() => {
    if (lat === undefined || lng === undefined) return;
    let over = false;
    let stopNative: (() => void) | null = null;
    let stopWeb: (() => void) | null = null;
    // magnetic north to true north: the World Magnetic Model here, Android's own model in the app (below)
    let declination = magneticDeclination(lat, lng);
    let target: number | null = null;
    let shown: number | null = null;
    let reading: Omit<Compass, "heading"> = { accuracy: null, tilt: null, source: "web" };
    let frame = 0;
    let gaveUp = 0;

    const tick = () => {
      frame = 0;
      if (over || target === null) return;
      shown = shown === null ? target : (shown + turnFrom(shown, target) * 0.3 + 360) % 360;
      if (Math.abs(turnFrom(shown, target)) > 0.3) frame = requestAnimationFrame(tick);
      else shown = target;
      setState({ heading: shown, ...reading });
    };
    const feed = (magnetic: number, r: Omit<Compass, "heading">) => {
      if (over || !Number.isFinite(magnetic)) return;
      window.clearTimeout(gaveUp);
      target = (((magnetic + declination) % 360) + 360) % 360;
      reading = r;
      if (!frame) frame = requestAnimationFrame(tick);
    };

    // the browser's absolute orientation: alpha counter-clockwise from north, the phone lying flat
    const web = () => {
      const on = (e: DeviceOrientationAbs) => {
        if (e.alpha === null || e.alpha === undefined) return;
        if (e.type === "deviceorientation" && !e.absolute) return; // relative to wherever it started
        const tilt = e.beta === null || e.gamma === null ? null : Math.max(Math.abs(e.beta), Math.abs(e.gamma));
        feed(360 - e.alpha + screenAngle(), { accuracy: null, tilt, source: "web" });
      };
      const name = "ondeviceorientationabsolute" in window ? "deviceorientationabsolute" : "deviceorientation";
      window.addEventListener(name, on as EventListener);
      stopWeb = () => window.removeEventListener(name, on as EventListener);
    };

    gaveUp = window.setTimeout(() => !over && target === null && setState("none"), 3000);

    (async () => {
      if (IS_APP) {
        const { declinationAt, followHeading } = await import("@/lib/phone-care");
        const d = await declinationAt(lat, lng);
        if (d !== null) declination = d;
        if (over) return;
        const stop = await followHeading((h) =>
          feed(h.heading, {
            accuracy: typeof h.accuracy === "number" && h.accuracy >= 0 ? h.accuracy : null,
            tilt: typeof h.tilt === "number" ? h.tilt : null,
            source: "native",
          }),
        );
        if (over) {
          stop?.();
          return;
        }
        if (stop) {
          stopNative = stop;
          return;
        }
      }
      web();
    })();

    return () => {
      over = true;
      window.clearTimeout(gaveUp);
      if (frame) cancelAnimationFrame(frame);
      stopNative?.();
      stopWeb?.();
    };
  }, [lat, lng]);

  return state;
}

/**
 * The dial: north and the other three on its rim, the qibla as a green arrow from the middle. With a
 * compass it turns with the phone, a dashed line marking the phone's top; without one north is at the top.
 */
function Dial({ bearing, heading }: { bearing: number; heading: number | null }) {
  const turn = heading ?? 0;
  const at = (deg: number, r: number) => {
    const a = ((deg - turn) * Math.PI) / 180;
    return { x: 100 + r * Math.sin(a), y: 100 - r * Math.cos(a) };
  };
  const tip = at(bearing, 62);
  const base = at(bearing, 48);
  const side = (s: number) => {
    const a = ((bearing - turn + 90) * Math.PI) / 180;
    return `${base.x + s * 7 * Math.sin(a)},${base.y - s * 7 * Math.cos(a)}`;
  };
  const ticks = Array.from({ length: 12 }, (_, i) => i * 30);
  const names: [number, string][] = [
    [0, "উত্তর"],
    [90, "পূর্ব"],
    [180, "দক্ষিণ"],
    [270, "পশ্চিম"],
  ];
  return (
    <svg viewBox="-14 -14 228 228" className="mx-auto block w-[min(80vw,19rem)]" aria-hidden="true">
      <circle cx="100" cy="100" r="68" className="fill-leaf stroke-rule-strong" strokeWidth="1.5" />
      {ticks.map((d) => {
        const a = at(d, d % 90 ? 62 : 56);
        const b = at(d, 68);
        return <line key={d} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stroke-rule-strong" strokeWidth={d % 90 ? 1.2 : 2} />;
      })}
      {names.map(([d, name]) => {
        const p = at(d, 87);
        return (
          <text key={d} x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" className={d ? "fill-ink-3" : "fill-ink font-semibold"} fontSize="13">
            {name}
          </text>
        );
      })}
      {heading !== null && <line x1="100" y1="100" x2="100" y2="32" className="stroke-ink-3" strokeWidth="1.5" strokeDasharray="4 4" />}
      <line x1="100" y1="100" x2={base.x} y2={base.y} className="stroke-green" strokeWidth="4" strokeLinecap="round" />
      <polygon points={`${tip.x},${tip.y} ${side(1)} ${side(-1)}`} className="fill-green" />
      <circle cx="100" cy="100" r="5" className="fill-ink" />
    </svg>
  );
}

/** What the compass says now, in words (lib/qibla.ts compassWords). */
function CompassStatus({ c, bearing }: { c: Compass; bearing: number }) {
  const { say, turn, notes } = compassWords(c, bearing);
  return (
    <div className="mt-5 space-y-2 text-center">
      <p className="text-[1.15rem] font-medium text-ink">
        {/* only the words are announced, not each new degree */}
        <span aria-live="polite">{say}</span>
        {turn !== null && <span className="text-ink-2"> ({bn(turn)}°)</span>}
      </p>
      {notes.map((n) => (
        <p key={n} className="text-[0.95rem] leading-7 text-ink-2">
          {n}
        </p>
      ))}
    </div>
  );
}

export function Qibla() {
  const app = useAppState();
  const place = app?.settings.place ?? null;
  const near = !!place && kaabaDistanceKm(place.lat, place.lng) < NEAR_KAABA_KM;
  const compass = useCompass(place && !near ? place : null);

  return (
    <article className="rise mx-auto max-w-2xl gutter pt-8 pb-10 sm:px-6">
      <h1 className="display text-[1.9rem] leading-snug text-ink">কিবলার দিক</h1>
      {!app ? null : !place ? (
        <div className="leaf mt-6 gutter-5 py-5">
          <p className="leading-8 text-ink">কিবলার দিক মাপতে আপনার এলাকা বাছাই করা দরকার।</p>
          <Link href={PLACE_HREF} className="btn btn-primary mt-4">
            এলাকা বাছাই করুন
          </Link>
        </div>
      ) : near ? (
        <div className="leaf mt-6 gutter-5 py-5">
          <p className="leading-8 text-ink">
            আপনার বাছাই করা এলাকা ({place.label}) কাবার খুব কাছে। এত কাছে দিকটি নির্ভর করে আপনি ঠিক কোথায় আছেন তার ওপর, তাই
            এখানে কোনো দিক দেখানো হচ্ছে না। কাছের মসজিদের কিবলা দেখে নিন।
          </p>
          <Link href={PLACE_HREF} className="link mt-2 inline-flex min-h-12 items-center">
            এলাকা বদলান
          </Link>
        </div>
      ) : (
        <Found place={place} compass={compass} />
      )}
    </article>
  );
}

function Found({ place, compass }: { place: { lat: number; lng: number; label: string }; compass: Compass | "looking" | "none" }) {
  const bearing = qiblaBearing(place.lat, place.lng);
  const words = directionWords(bearing);
  const c = typeof compass === "object" ? compass : null;
  return (
    <>
      <section aria-label="কিবলা" className="mt-5 text-center">
        <p className="eyebrow">{place.label} থেকে</p>
        <p className="display mt-2 text-[2.6rem] leading-tight text-ink">{degreesBn(bearing)}</p>
        <p className="mt-1 text-[1.2rem] text-ink">{words}</p>
        <p className="mt-1 text-[0.95rem] text-ink-3">উত্তর থেকে ঘড়ির কাঁটার দিকে মেপে</p>
      </section>

      <div className="mt-6" role="img" aria-label={`কিবলা ${degreesBn(bearing)}, ${words}`}>
        <Dial bearing={bearing} heading={c ? c.heading : null} />
      </div>

      {c ? (
        <CompassStatus c={c} bearing={bearing} />
      ) : compass === "none" ? (
        <p className="mt-5 text-center text-[0.95rem] leading-7 text-ink-2">
          {IS_APP ? "এই ফোনে কম্পাস পাওয়া যায়নি।" : "এখানে কম্পাস পাওয়া যায়নি।"} ছবিতে ওপরের দিকটি উত্তর।
        </p>
      ) : null}

      <div className="leaf mt-8 space-y-3 gutter-5 py-5 text-[0.95rem] leading-7 text-ink-2">
        <p>লোহা, চুম্বক, স্পিকার বা অন্য যন্ত্রের কাছে কম্পাস ভুল দেখাতে পারে। কাছের মসজিদের কিবলার সাথে মিলিয়ে নিন।</p>
        <p>
          দিকটি মাপা হয়েছে আপনার বাছাই করা এলাকা “{place.label}” থেকে। অন্য কোথাও থাকলে এলাকা বদলে নিন।
          <br />
          <Link href={PLACE_HREF} className="link inline-flex min-h-12 items-center font-medium">
            এলাকা বদলান
          </Link>
        </p>
      </div>
    </>
  );
}

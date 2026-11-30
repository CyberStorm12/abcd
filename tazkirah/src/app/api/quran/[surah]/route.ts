import { NextResponse } from "next/server";
import { getAyahs } from "@/server/corpus";

const FIELDS = { taisirul: "bn_taisirul", muhiuddin: "bn_muhiuddin", zakaria: "bn_zakaria", en: "en_sahih" } as const;

/** Alternative translations of a whole surah, fetched only when the reader asks for them. */
export async function GET(req: Request, { params }: { params: Promise<{ surah: string }> }) {
  const surah = Number((await params).surah);
  if (!Number.isInteger(surah) || surah < 1 || surah > 114) return NextResponse.json({}, { status: 400 });
  const wanted = (new URL(req.url).searchParams.get("fields") ?? "").split(",").filter((f): f is keyof typeof FIELDS => f in FIELDS);
  const ayahs = getAyahs(surah);
  const out: Record<string, string[]> = {};
  for (const f of wanted) out[f] = ayahs.map((a) => a[FIELDS[f]]);
  return NextResponse.json(out, { headers: { "cache-control": "public, max-age=604800, immutable" } });
}

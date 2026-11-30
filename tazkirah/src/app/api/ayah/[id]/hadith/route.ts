import { NextResponse } from "next/server";
import { hadithsQuotingAyah } from "@/server/corpus";
import { citeBn } from "@/lib/citation";

/** Hadiths whose Arabic text quotes this ayah verbatim (see scripts/data/build.ts). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 6236) return NextResponse.json({ items: [] }, { status: 400 });
  const items = hadithsQuotingAyah(id, 40).map((h) => ({
    collection: h.collection,
    ref: h.ref,
    citation: citeBn(`${h.collection}:${h.ref}`),
    grade: h.grade_class,
    coverage: h.coverage,
    bn: h.bn,
    en: h.bn ? null : h.en,
  }));
  return NextResponse.json({ items }, { headers: { "cache-control": "public, max-age=86400" } });
}

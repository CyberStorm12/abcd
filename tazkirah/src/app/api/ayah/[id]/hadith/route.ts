import { NextResponse } from "next/server";
import { getAyahPlain, hadithsQuotingAyah } from "@/server/corpus";
import { citeBn } from "@/lib/citation";
import { quoteExcerpt } from "@/lib/arabic";

/**
 * Hadiths whose Arabic text quotes this ayah verbatim (see scripts/data/build.ts).
 * `ar` is a short Arabic excerpt around the quotation, only for narrations with no Bengali or English.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 6236) return NextResponse.json({ items: [] }, { status: 400 });
  const plain = getAyahPlain(id) ?? "";
  const items = hadithsQuotingAyah(id, 40).map((h) => ({
    collection: h.collection,
    ref: h.ref,
    citation: citeBn(`${h.collection}:${h.ref}`),
    grade: h.grade_class,
    coverage: h.coverage,
    bn: h.bn,
    en: h.bn ? null : h.en,
    ar: !h.bn && !h.en && h.ar ? quoteExcerpt(h.ar, plain) : null,
  }));
  return NextResponse.json({ items }, { headers: { "cache-control": "public, max-age=86400" } });
}

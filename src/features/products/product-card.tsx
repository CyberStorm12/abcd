import Link from "next/link";
import { Star } from "lucide-react";
import { formatBDT } from "@/lib/format";

type ProductCardProps = {
  product: {
    slug: string;
    name: string;
    basePrice: number | string;
    compareAtPrice?: number | string | null;
    ratingAverage: number | string;
    vendor: { storeName: string };
    images: { url: string }[];
  };
};

export function ProductCard({ product }: ProductCardProps) {
  return (
    <Link href={`/product/${product.slug}`} className="group rounded-3xl border border-slate-200 bg-white p-4 shadow-soft transition hover:-translate-y-1">
      <div className="aspect-square rounded-2xl bg-gradient-to-br from-slate-100 to-slate-200" />
      <p className="mt-4 text-xs font-medium text-brand-700">{product.vendor.storeName}</p>
      <h3 className="mt-2 line-clamp-2 font-semibold text-slate-900">{product.name}</h3>
      <div className="mt-2 flex items-center gap-1 text-amber-500"><Star className="h-4 w-4 fill-current" /> <span className="text-sm text-slate-700">{product.ratingAverage}</span></div>
      <div className="mt-3 flex items-center gap-2">
        <span className="text-lg font-bold text-slate-900">{formatBDT(product.basePrice)}</span>
        {product.compareAtPrice ? <span className="text-sm text-slate-400 line-through">{formatBDT(product.compareAtPrice)}</span> : null}
      </div>
    </Link>
  );
}

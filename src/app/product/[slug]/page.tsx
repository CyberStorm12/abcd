import { notFound } from "next/navigation";
import { Star, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatBDT } from "@/lib/format";
import { getProductBySlug } from "@/server/repositories/product.repository";

export default async function ProductDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const product = await getProductBySlug(slug);
  if (!product) return notFound();

  return (
    <div className="container-shell py-10">
      <div className="grid gap-8 lg:grid-cols-2">
        <div className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-soft">
          <div className="aspect-square rounded-3xl bg-gradient-to-br from-slate-100 to-slate-200" />
        </div>
        <div>
          <p className="text-sm font-medium text-brand-700">{product.vendor.storeName}</p>
          <h1 className="mt-2 text-3xl font-bold">{product.name}</h1>
          <div className="mt-3 flex items-center gap-2 text-sm text-slate-600"><Star className="h-4 w-4 fill-amber-400 text-amber-400" /> {product.ratingAverage.toString()} ({product.ratingCount} reviews)</div>
          <div className="mt-6 flex items-center gap-3">
            <span className="text-3xl font-bold">{formatBDT(product.basePrice.toString())}</span>
            {product.compareAtPrice ? <span className="text-slate-400 line-through">{formatBDT(product.compareAtPrice.toString())}</span> : null}
          </div>
          <p className="mt-6 text-slate-600">{product.description}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button>Add to cart</Button>
            <Button variant="outline">Add to wishlist</Button>
          </div>
          <div className="mt-8 rounded-2xl bg-slate-50 p-4 text-sm text-slate-700">
            <Truck className="mr-2 inline h-4 w-4 text-brand-600" /> Estimated delivery: 1-2 days in Dhaka, 2-4 days outside Dhaka.
          </div>
        </div>
      </div>
    </div>
  );
}

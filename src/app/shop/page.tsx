import { ProductCard } from "@/features/products/product-card";
import { getShopProducts } from "@/server/repositories/product.repository";

export default async function ShopPage() {
  const products = await getShopProducts();

  return (
    <div className="container-shell py-10">
      <div className="mb-8 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Shop all products</h1>
          <p className="mt-2 text-sm text-slate-600">Filter, search, sort and pagination hooks plug into this route next.</p>
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <aside className="rounded-3xl border border-slate-200 bg-white p-5 shadow-soft">
          <h2 className="font-semibold">Filters</h2>
          <div className="mt-4 space-y-4 text-sm text-slate-600">
            <p>Category</p><p>Brand</p><p>Price</p><p>Rating</p><p>Stock</p>
          </div>
        </aside>
        <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
          {products.map((product) => <ProductCard key={product.id} product={product as any} />)}
        </div>
      </div>
    </div>
  );
}

import Link from "next/link";
import { ArrowRight, ShieldCheck, Store, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/components/shared/section-heading";
import { ProductCard } from "@/features/products/product-card";
import { getFeaturedProducts } from "@/server/repositories/product.repository";

export default async function HomePage() {
  const products = await getFeaturedProducts();

  return (
    <div>
      <section className="container-shell py-10">
        <div className="grid gap-6 lg:grid-cols-[1.4fr_0.6fr]">
          <div className="rounded-[2rem] bg-gradient-to-br from-brand-700 via-brand-600 to-emerald-500 p-8 text-white shadow-soft sm:p-12">
            <p className="inline-flex rounded-full bg-white/15 px-3 py-1 text-xs font-medium">Bangladesh-first multivendor marketplace</p>
            <h1 className="mt-6 max-w-2xl text-4xl font-bold tracking-tight sm:text-5xl">Premium shopping for Dhaka and all across Bangladesh.</h1>
            <p className="mt-5 max-w-2xl text-sm text-white/85 sm:text-base">Buyer storefront, vendor operations and admin control in one production-minded Next.js architecture.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/shop"><Button>Start shopping</Button></Link>
              <Link href="/vendors"><Button variant="outline" className="border-white/30 bg-white/10 text-white hover:bg-white/20">Become a vendor</Button></Link>
            </div>
          </div>
          <div className="grid gap-4">
            {[
              { icon: Truck, title: "Fast delivery", body: "Dhaka and nationwide shipping logic ready." },
              { icon: Store, title: "Multivendor", body: "Original architecture for customer, vendor and admin roles." },
              { icon: ShieldCheck, title: "Production-minded", body: "Auth, validation, Prisma and clean structure included." }
            ].map((item) => (
              <div key={item.title} className="rounded-3xl border border-slate-200 bg-white p-6 shadow-soft">
                <item.icon className="h-8 w-8 text-brand-600" />
                <h3 className="mt-4 font-semibold">{item.title}</h3>
                <p className="mt-2 text-sm text-slate-600">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="container-shell py-8">
        <SectionHeading title="Featured products" subtitle="Fresh Bangladesh-focused demo catalog from the seeded database." />
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {products.map((product) => (
            <ProductCard key={product.id} product={product as any} />
          ))}
        </div>
      </section>

      <section className="container-shell py-12">
        <div className="rounded-[2rem] border border-slate-200 bg-white p-8 shadow-soft">
          <SectionHeading title="Platform roadmap included" subtitle="The scaffold already reflects buyer flows, vendor tools, admin modules and Bangladesh-localized commerce rules." />
          <div className="grid gap-4 md:grid-cols-3">
            {[
              "Storefront + product discovery",
              "Checkout + COD payment abstraction",
              "Vendor + admin dashboards"
            ].map((text) => (
              <div key={text} className="rounded-2xl bg-slate-50 p-4 text-sm font-medium text-slate-700">{text} <ArrowRight className="ml-2 inline h-4 w-4" /></div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

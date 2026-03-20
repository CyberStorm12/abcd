import { Button } from "@/components/ui/button";
import { formatBDT } from "@/lib/format";

export default function CheckoutPage() {
  return (
    <div className="container-shell py-10">
      <h1 className="text-3xl font-bold">Checkout</h1>
      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-soft">
          <section>
            <h2 className="font-semibold">Delivery address</h2>
            <p className="mt-2 text-sm text-slate-600">Dhaka / Dhaka / Mirpur / Mirpur DOHS / 1216</p>
          </section>
          <section>
            <h2 className="font-semibold">Payment method</h2>
            <p className="mt-2 text-sm text-slate-600">Cash on Delivery is enabled first, with provider abstraction ready for bKash, Nagad, Rocket and SSLCommerz.</p>
          </section>
          <Button>Place order</Button>
        </div>
        <aside className="rounded-3xl border border-slate-200 bg-white p-6 shadow-soft">
          <h2 className="font-semibold">Summary</h2>
          <div className="mt-4 space-y-3 text-sm text-slate-700">
            <div className="flex justify-between"><span>Subtotal</span><span>{formatBDT(2490)}</span></div>
            <div className="flex justify-between"><span>Shipping</span><span>{formatBDT(70)}</span></div>
            <div className="flex justify-between"><span>Discount</span><span>-{formatBDT(200)}</span></div>
            <div className="flex justify-between border-t border-slate-200 pt-3 font-semibold"><span>Total</span><span>{formatBDT(2360)}</span></div>
          </div>
        </aside>
      </div>
    </div>
  );
}

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { formatBDT } from "@/lib/format";
import { db } from "@/lib/db";

export default async function CartPage() {
  const cart = await db.cart.findFirst({ include: { items: { include: { product: true } } } });
  const subtotal = cart?.items.reduce((sum, item) => sum + Number(item.unitPrice) * item.quantity, 0) ?? 0;

  return (
    <div className="container-shell py-10">
      <h1 className="text-3xl font-bold">Your cart</h1>
      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          {cart?.items.map((item) => (
            <div key={item.id} className="rounded-3xl border border-slate-200 bg-white p-5 shadow-soft">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="font-semibold">{item.product.name}</h2>
                  <p className="mt-1 text-sm text-slate-600">Quantity: {item.quantity}</p>
                </div>
                <p className="font-semibold">{formatBDT(Number(item.unitPrice) * item.quantity)}</p>
              </div>
            </div>
          ))}
        </div>
        <aside className="rounded-3xl border border-slate-200 bg-white p-6 shadow-soft">
          <h2 className="font-semibold">Order summary</h2>
          <div className="mt-4 flex justify-between text-sm"><span>Subtotal</span><span>{formatBDT(subtotal)}</span></div>
          <div className="mt-4 flex justify-between text-sm"><span>Estimated shipping</span><span>{formatBDT(70)}</span></div>
          <div className="mt-4 flex justify-between border-t border-slate-200 pt-4 font-semibold"><span>Total</span><span>{formatBDT(subtotal + 70)}</span></div>
          <Link href="/checkout" className="mt-6 block"><Button className="w-full">Proceed to checkout</Button></Link>
        </aside>
      </div>
    </div>
  );
}

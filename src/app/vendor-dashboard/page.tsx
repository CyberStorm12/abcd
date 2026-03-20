const cards = ["Products", "Orders", "Coupons", "Earnings", "Settings"];

export default function VendorDashboardPage() {
  return (
    <div className="container-shell py-10">
      <h1 className="text-3xl font-bold">Vendor dashboard</h1>
      <div className="mt-6 grid gap-4 md:grid-cols-5">
        {cards.map((card) => <div key={card} className="rounded-3xl border border-slate-200 bg-white p-5 shadow-soft">{card}</div>)}
      </div>
    </div>
  );
}

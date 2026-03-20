export function Footer() {
  return (
    <footer className="mt-16 border-t border-slate-200 bg-white">
      <div className="container-shell grid gap-8 py-12 md:grid-cols-4">
        <div>
          <h3 className="font-semibold">BanglaBazaar</h3>
          <p className="mt-3 text-sm text-slate-600">Modern Bangladesh marketplace with buyer, vendor and admin experiences.</p>
        </div>
        <div><h4 className="font-medium">Shop</h4><p className="mt-3 text-sm text-slate-600">Electronics, fashion, home, beauty and essentials.</p></div>
        <div><h4 className="font-medium">Support</h4><p className="mt-3 text-sm text-slate-600">Dhaka and nationwide delivery-ready architecture.</p></div>
        <div><h4 className="font-medium">Seller Zone</h4><p className="mt-3 text-sm text-slate-600">Vendor onboarding, product management and payouts.</p></div>
      </div>
    </footer>
  );
}

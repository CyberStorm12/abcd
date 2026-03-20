import Link from "next/link";
import { Search, ShoppingCart, Heart, User } from "lucide-react";
import { Logo } from "@/components/shared/logo";
import { Input } from "@/components/ui/input";

export function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="container-shell flex h-20 items-center gap-4">
        <Logo />
        <div className="hidden flex-1 items-center rounded-2xl border border-slate-200 bg-slate-50 px-3 md:flex">
          <Search className="h-4 w-4 text-slate-400" />
          <Input placeholder="Search products, brands, vendors..." className="border-0 bg-transparent" />
        </div>
        <nav className="ml-auto flex items-center gap-2 sm:gap-4">
          <Link href="/shop" className="text-sm font-medium text-slate-700">Shop</Link>
          <Link href="/vendors" className="text-sm font-medium text-slate-700">Vendors</Link>
          <Link href="/account/wishlist" className="rounded-xl p-2 hover:bg-slate-100"><Heart className="h-5 w-5" /></Link>
          <Link href="/cart" className="rounded-xl p-2 hover:bg-slate-100"><ShoppingCart className="h-5 w-5" /></Link>
          <Link href="/login" className="rounded-xl p-2 hover:bg-slate-100"><User className="h-5 w-5" /></Link>
        </nav>
      </div>
    </header>
  );
}

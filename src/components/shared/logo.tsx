import Link from "next/link";

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2 text-xl font-bold text-slate-900">
      <span className="rounded-xl bg-brand-600 px-2 py-1 text-white">৳</span>
      <span>BanglaBazaar</span>
    </Link>
  );
}

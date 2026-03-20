import Link from "next/link";

const pages = ["profile", "orders", "addresses", "wishlist", "reviews", "notifications"];

export default function AccountPage() {
  return (
    <div className="container-shell py-10">
      <h1 className="text-3xl font-bold">Customer account</h1>
      <div className="mt-6 grid gap-4 md:grid-cols-3">
        {pages.map((page) => (
          <Link key={page} href={`/account/${page}`} className="rounded-3xl border border-slate-200 bg-white p-5 capitalize shadow-soft">{page}</Link>
        ))}
      </div>
    </div>
  );
}

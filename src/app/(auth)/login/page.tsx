import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function LoginPage() {
  return (
    <div className="container-shell flex min-h-[70vh] items-center justify-center py-10">
      <div className="w-full max-w-md rounded-[2rem] border border-slate-200 bg-white p-8 shadow-soft">
        <h1 className="text-3xl font-bold">Login</h1>
        <div className="mt-6 space-y-4">
          <Input placeholder="Email" />
          <Input placeholder="Password" type="password" />
          <Button className="w-full">Sign in</Button>
        </div>
        <p className="mt-4 text-sm text-slate-600">Demo credentials are in the README. <Link href="/register" className="text-brand-700">Create account</Link></p>
      </div>
    </div>
  );
}

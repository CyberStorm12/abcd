import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function RegisterPage() {
  return (
    <div className="container-shell flex min-h-[70vh] items-center justify-center py-10">
      <div className="w-full max-w-md rounded-[2rem] border border-slate-200 bg-white p-8 shadow-soft">
        <h1 className="text-3xl font-bold">Register</h1>
        <div className="mt-6 space-y-4">
          <Input placeholder="Full name" />
          <Input placeholder="Email" />
          <Input placeholder="Bangladesh phone number" />
          <Input placeholder="Password" type="password" />
          <Button className="w-full">Create account</Button>
        </div>
      </div>
    </div>
  );
}

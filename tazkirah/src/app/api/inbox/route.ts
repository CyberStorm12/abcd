import { NextResponse } from "next/server";
import { inboxFor, isProfileId } from "@/server/appdb";

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!isProfileId(id)) return NextResponse.json({ items: [] });
  return NextResponse.json({ items: inboxFor(id) });
}

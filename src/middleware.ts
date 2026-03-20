export { auth as middleware } from "@/server/auth";

export const config = {
  matcher: ["/account/:path*", "/vendor-dashboard/:path*", "/admin/:path*"]
};

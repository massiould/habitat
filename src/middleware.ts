import { NextResponse, type NextRequest } from "next/server";
import { getIronSession } from "iron-session";
import { sessionOptions, type SessionData } from "@/lib/session";

export async function middleware(req: NextRequest) {
  const res = NextResponse.next();
  const s = await getIronSession<SessionData>(req, res, sessionOptions());
  if (!s.userId) return NextResponse.redirect(new URL("/login", req.url));
  const p = req.nextUrl.pathname;
  if (s.role === "TENANT" && (p.startsWith("/admin") || p.startsWith("/edl")))
    return NextResponse.redirect(new URL("/bail", req.url));
  return res;
}

export const config = { matcher: ["/admin/:path*", "/bail/:path*", "/edl/:path*", "/bienvenue", "/etat-des-lieux"] };

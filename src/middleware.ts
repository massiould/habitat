import { NextResponse, type NextRequest } from "next/server";
import { getIronSession } from "iron-session";
import { sessionOptions, type SessionData } from "@/lib/session";

export async function middleware(req: NextRequest) {
  const res = NextResponse.next();
  const s = await getIronSession<SessionData>(req, res, sessionOptions());
  if (!s.userId) {
    // après connexion, revenir à la page demandée (ex. lien « Relire et signer » d'un email)
    const login = new URL("/login", req.url);
    if (req.nextUrl.pathname !== "/bienvenue") login.searchParams.set("next", req.nextUrl.pathname + req.nextUrl.search);
    return NextResponse.redirect(login);
  }
  const p = req.nextUrl.pathname;
  if (s.role === "TENANT" && (p.startsWith("/admin") || p.startsWith("/edl") || p.startsWith("/biens")))
    return NextResponse.redirect(new URL("/bail", req.url));
  return res;
}

export const config = { matcher: ["/biens", "/admin/:path*", "/bail/:path*", "/edl/:path*", "/bienvenue", "/etat-des-lieux", "/quittances", "/signalements/:path*"] };

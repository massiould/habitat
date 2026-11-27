import { getIronSession, type SessionOptions } from "iron-session";
import { cookies } from "next/headers";

export type SessionData = { userId?: string; role?: "OWNER" | "TENANT" };

export const sessionOptions = (): SessionOptions => ({
  password: process.env.SESSION_SECRET!,
  cookieName: "habitat",
  ttl: 60 * 60 * 24 * 30,
  cookieOptions: { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" },
});

export async function getSession() {
  return getIronSession<SessionData>(await cookies(), sessionOptions());
}

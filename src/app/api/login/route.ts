import { ensureOwner, needsOnboarding, verifyCredentials } from "@/lib/auth";
import { getSession } from "@/lib/session";
import { HttpError, route } from "@/lib/http";

export const POST = route(async (req: Request) => {
  const { username, password } = await req.json();
  await ensureOwner();
  const user = await verifyCredentials(String(username ?? ""), String(password ?? ""));
  if (!user) throw new HttpError(401, "Identifiant ou mot de passe incorrect");
  const s = await getSession();
  s.userId = user.id;
  s.role = user.role;
  await s.save();
  return Response.json({ redirect: user.role === "OWNER" ? "/admin" : needsOnboarding(user) ? "/bienvenue" : "/bail" });
});

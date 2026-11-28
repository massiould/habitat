import { requireUser } from "@/lib/auth";
import { route } from "@/lib/http";
import { setOwnPassword } from "@/lib/onboarding";

export const POST = route(async (req: Request) => {
  const user = await requireUser();
  const { password } = await req.json();
  await setOwnPassword(user, password);
  return Response.json({ ok: true, redirect: user.role === "OWNER" ? "/admin" : "/bail" });
});

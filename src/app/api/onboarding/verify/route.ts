import { requireUser } from "@/lib/auth";
import { route } from "@/lib/http";
import { verifyEmailCode } from "@/lib/onboarding";

export const POST = route(async (req: Request) => {
  const user = await requireUser();
  const { code } = await req.json();
  const email = await verifyEmailCode(user, code);
  return Response.json({ ok: true, email });
});

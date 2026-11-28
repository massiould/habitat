import { requireUser } from "@/lib/auth";
import { route } from "@/lib/http";
import { sendEmailCode } from "@/lib/onboarding";

export const POST = route(async (req: Request) => {
  const user = await requireUser();
  const { email } = await req.json();
  await sendEmailCode(user, email);
  return Response.json({ ok: true });
});

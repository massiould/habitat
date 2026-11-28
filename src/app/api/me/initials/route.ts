import { checkInitialsImage, requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { route } from "@/lib/http";
import { finalizeLeaseIfReady } from "@/lib/lease/ready";

/** Enregistre les initiales ; si le bail attendait seulement elles, il est finalisé. */
export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER", "TENANT");
  const { initialsPng } = await req.json();
  await db.user.update({ where: { id: user.id }, data: { initialsPng: checkInitialsImage(initialsPng) } });
  const res = await finalizeLeaseIfReady();
  return Response.json({ ok: true, ...res });
});

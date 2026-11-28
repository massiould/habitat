import { checkInitialsImage, requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { route } from "@/lib/http";
import { finalizeLeaseIfReady } from "@/lib/lease/ready";
import { finalizeInventoryIfReady } from "@/lib/inventory/ready";

/** Enregistre les initiales ; si le bail attendait seulement elles, il est finalisé. */
export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER", "TENANT");
  const { initialsPng } = await req.json();
  await db.user.update({ where: { id: user.id }, data: { initialsPng: checkInitialsImage(initialsPng) } });
  // un document qui n'attendait plus que ces initiales est finalisé
  const lease = await finalizeLeaseIfReady();
  const inventory = await finalizeInventoryIfReady();
  return Response.json({ ok: true, ...lease, inventory });
});

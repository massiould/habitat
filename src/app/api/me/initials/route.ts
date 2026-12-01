import { checkInitialsImage, requireRole } from "@/lib/auth";
import { leaseIdsOf } from "@/lib/access";
import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { getLease } from "@/lib/lease/store";
import { getInventory } from "@/lib/inventory/store";
import { finalizeLeaseIfReady } from "@/lib/lease/ready";
import { finalizeInventoryIfReady } from "@/lib/inventory/ready";

/** Enregistre les initiales ; si le bail attendait seulement elles, il est finalisé. */
export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER", "TENANT");
  const { initialsPng } = await req.json();
  await db.user.update({ where: { id: user.id }, data: { initialsPng: checkInitialsImage(initialsPng) } });
  // un document qui n'attendait plus que ces initiales est finalisé (pour chacun de ses baux)
  let lease: Awaited<ReturnType<typeof finalizeLeaseIfReady>> = {};
  let inventory: Awaited<ReturnType<typeof finalizeInventoryIfReady>> = {};
  for (const id of await leaseIdsOf(user)) {
    lease = { ...lease, ...(await finalizeLeaseIfReady(await getLease(user, id))) };
    const inv = await getInventory(user, id).catch((e) => (e instanceof HttpError && e.status === 404 ? null : Promise.reject(e)));
    if (inv) inventory = { ...inventory, ...(await finalizeInventoryIfReady(inv)) };
  }
  return Response.json({ ok: true, ...lease, inventory });
});

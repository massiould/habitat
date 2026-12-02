import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { route } from "@/lib/http";
import { getInventory } from "@/lib/inventory/store";
import { signaturesOf } from "@/lib/signing";
import { leaseIdFrom } from "@/lib/lease-param";

export const GET = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const inv = await getInventory(user, leaseIdFrom(req));
  return Response.json({
    locked: !!inv.entreeLockedAt,
    hasPdf: !!inv.entreePdfKey,
    photos: await db.photo.count({ where: { inventoryId: inv.id, phase: "ENTREE" } }),
    tenants: inv.tenants.length,
    signatures: (await signaturesOf("INVENTORY", inv.id, "ENTREE")).map((s) => ({ role: s.role })),
  });
});

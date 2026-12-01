import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { route } from "@/lib/http";
import { getInventory } from "@/lib/inventory/store";
import { signaturesOf } from "@/lib/signing";

export const GET = route(async () => {
  const user = await requireRole("OWNER");
  const inv = await getInventory(user);
  return Response.json({
    locked: !!inv.entreeLockedAt,
    hasPdf: !!inv.entreePdfKey,
    photos: await db.photo.count({ where: { inventoryId: inv.id, phase: "ENTREE" } }),
    signatures: (await signaturesOf("INVENTORY", inv.id, "ENTREE")).map((s) => ({ role: s.role })),
  });
});

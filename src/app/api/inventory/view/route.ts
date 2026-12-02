import { partiesInitials, requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { route } from "@/lib/http";
import { getInventory, roomTitles } from "@/lib/inventory/store";
import { signaturesOf } from "@/lib/signing";
import { leaseIdFrom } from "@/lib/lease-param";

/** Lecture seule de l'état des lieux d'entrée (bailleur et locataire). */
export const GET = route(async (req: Request) => {
  const user = await requireRole("OWNER", "TENANT");
  const inv = await getInventory(user, leaseIdFrom(req));
  const photos = await db.photo.findMany({ where: { inventoryId: inv.id, phase: "ENTREE" }, orderBy: { takenAt: "asc" } });
  const sigs = await signaturesOf("INVENTORY", inv.id, "ENTREE");
  const ini = await partiesInitials(inv);
  return Response.json({
    role: user.role,
    locked: !!inv.entreeLockedAt,
    hasPdf: !!inv.entreePdfKey,
    structure: inv.s,
    roomTitles: roomTitles(inv),
    values: inv.v,
    parties: { owner: inv.c.ownerName, tenant: inv.c.tenantName },
    dwelling: { address: inv.c.edlAddress, localisation: inv.c.edlLocalisation, description: inv.c.edlDescription, hotWater: inv.c.hotWater },
    photos: photos.map((p) => ({ id: p.id, sectionKey: p.sectionKey, caption: p.caption, takenAt: p.takenAt })),
    signatures: sigs.map((s) => ({ role: s.role, userId: s.userId, signerName: s.signerName, signedAt: s.signedAt })),
    me: user.id,
    myInitials: !!user.initialsPng || (user.role === "OWNER" && !!ini.OWNER),
    initials: { OWNER: !!ini.OWNER, TENANT: ini.TENANTS.length > 0 && ini.TENANTS.every(Boolean), TENANTS: ini.TENANTS.map(Boolean) },
    tenants: inv.tenants.map((t) => ({ userId: t.userId, name: t.name })),
  });
});

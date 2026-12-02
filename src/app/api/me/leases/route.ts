import { requireRole } from "@/lib/auth";
import { leaseIdsOf } from "@/lib/access";
import { db } from "@/lib/db";
import { route } from "@/lib/http";

/** Baux accessibles à la personne (bailleur : ceux de ses comptes ; locataire : les siens). */
export const GET = route(async () => {
  const user = await requireRole("OWNER", "TENANT");
  const ids = await leaseIdsOf(user);
  const rows = await db.lease.findMany({
    where: { id: { in: ids } },
    select: { id: true, lockedAt: true, property: { select: { label: true, address: true } }, unit: { select: { label: true } } },
    orderBy: { id: "asc" },
  });
  return Response.json({
    leases: rows.map((l) => ({
      id: l.id,
      label: l.unit ? `${l.property.label} — ${l.unit.label}` : l.property.label,
      address: l.property.address,
      status: l.lockedAt ? "SIGNE" : "BROUILLON",
    })),
  });
});

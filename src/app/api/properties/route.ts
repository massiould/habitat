import { requireRole } from "@/lib/auth";
import { accountIdsOf } from "@/lib/access";
import { db } from "@/lib/db";
import { route } from "@/lib/http";
import { createProperty } from "@/lib/property-store";
import { openIssueCounts } from "@/lib/issues";

/** Biens des comptes du bailleur, avec leurs baux. */
export const GET = route(async () => {
  const user = await requireRole("OWNER");
  const properties = await db.property.findMany({
    where: { accountId: { in: await accountIdsOf(user.id) } },
    orderBy: { createdAt: "asc" },
    include: { leases: { orderBy: { id: "asc" } } },
  });
  const open = await openIssueCounts(properties.map((p) => p.id));
  return Response.json({
    properties: properties.map((p) => ({
      id: p.id,
      label: p.label,
      address: p.address,
      rentalMode: p.rentalMode,
      openIssues: open[p.id] ?? 0,
      leases: p.leases.map((l) => ({
        id: l.id,
        status: l.lockedAt ? "SIGNE" : "BROUILLON",
        tenantNames: String((l.conditions as { tenantName?: unknown } | null)?.tenantName ?? ""),
      })),
    })),
  });
});

export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  return Response.json(await createProperty(user, await req.json()));
});

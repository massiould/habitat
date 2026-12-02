import { partiesInitials, requireRole, tenantAccounts } from "@/lib/auth";
import { route } from "@/lib/http";
import { getLease, sectionsOf, tenantOf } from "@/lib/lease/store";
import { LEASE_FIELDS, missingFields } from "@/lib/lease/template";
import { signaturesOf, tenantSignature } from "@/lib/signing";
import { db } from "@/lib/db";
import { leaseIdFrom } from "@/lib/lease-param";

export const GET = route(async (req: Request) => {
  const user = await requireRole("OWNER", "TENANT");
  const lease = await getLease(user, leaseIdFrom(req));
  const sigs = await signaturesOf("LEASE", lease.id);
  const ini = await partiesInitials(lease);
  const inv = await db.inventory.findFirst({ where: { leaseId: lease.id }, select: { id: true, entreePdfKey: true, entreeLockedAt: true } });
  const invSigs = inv ? await signaturesOf("INVENTORY", inv.id, "ENTREE") : [];
  // le locataire connecté ne voit et ne remplit que ses propres champs
  const me = user.role === "TENANT" ? tenantOf(lease, user.id) : undefined;
  const single = lease.tenants.length === 1;
  const tenantMissing = lease.tenants.map((t) => ({ name: t.name, fields: missingFields("TENANT", t.fields).map((f) => f.label) }));
  return Response.json({
    role: user.role,
    me: user.id,
    locked: !!lease.lockedAt,
    hasPdf: !!lease.pdfKey,
    inventoryHasPdf: !!inv?.entreePdfKey,
    inventoryAwaitingTenant: !!inv && !inv.entreeLockedAt && !!me && !tenantSignature(invSigs, me.userId ?? user.id, single),
    myInitials: !!user.initialsPng,
    initials: { OWNER: !!ini.OWNER, TENANT: ini.TENANTS.length > 0 && ini.TENANTS.every(Boolean), TENANTS: ini.TENANTS.map(Boolean) },
    myEmailVerified: !!user.emailVerifiedAt,
    fieldDefs: LEASE_FIELDS,
    fields: user.role === "TENANT" ? { ...lease.owner, ...(me?.fields ?? {}) } : lease.fields,
    conditions: user.role === "OWNER" ? lease.c : undefined,
    solidarity: lease.solidarity,
    names: { owner: lease.c.ownerName, tenant: lease.c.tenantName, me: me?.name ?? null },
    missing: {
      OWNER: missingFields("OWNER", lease.owner).map((f) => f.label),
      TENANT: me ? missingFields("TENANT", me.fields).map((f) => f.label) : tenantMissing.flatMap((t) => t.fields),
      TENANTS: tenantMissing,
    },
    sections: sectionsOf(lease),
    tenants: user.role === "OWNER" ? await tenantAccounts(lease) : lease.tenants.map((t) => ({ userId: t.userId, name: t.name })),
    signatures: sigs.map((s) => ({ role: s.role, userId: s.userId, signerName: s.signerName, signedAt: s.signedAt })),
  });
});

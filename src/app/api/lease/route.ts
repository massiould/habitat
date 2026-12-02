import { leaseTenants, partiesInitials, requireRole } from "@/lib/auth";
import { route } from "@/lib/http";
import { getLease } from "@/lib/lease/store";
import { LEASE_FIELDS, leaseSections, missingFields } from "@/lib/lease/template";
import { signaturesOf } from "@/lib/signing";
import { db } from "@/lib/db";
import { leaseIdFrom } from "@/lib/lease-param";

export const GET = route(async (req: Request) => {
  const user = await requireRole("OWNER", "TENANT");
  const lease = await getLease(user, leaseIdFrom(req));
  const sigs = await signaturesOf("LEASE", lease.id);
  const ini = await partiesInitials(lease);
  const tenantUser = user.role === "OWNER" ? (await leaseTenants(lease.id))[0] ?? null : null;
  const inv = await db.inventory.findFirst({ where: { leaseId: lease.id }, select: { id: true, entreePdfKey: true, entreeLockedAt: true } });
  const invTenantSig = inv ? await db.signature.findFirst({ where: { docType: "INVENTORY", docId: inv.id, phase: "ENTREE", role: "TENANT" } }) : null;
  return Response.json({
    role: user.role,
    locked: !!lease.lockedAt,
    hasPdf: !!lease.pdfKey,
    inventoryHasPdf: !!inv?.entreePdfKey,
    inventoryAwaitingTenant: !!inv && !inv.entreeLockedAt && !invTenantSig,
    myInitials: !!user.initialsPng,
    initials: { OWNER: !!ini.OWNER, TENANT: !!ini.TENANT },
    myEmailVerified: !!user.emailVerifiedAt,
    tenantAccount: tenantUser
      ? { username: tenantUser.username, email: tenantUser.email, emailVerified: !!tenantUser.emailVerifiedAt, ownPassword: !tenantUser.mustChangePassword }
      : null,
    fieldDefs: LEASE_FIELDS,
    fields: lease.fields,
    conditions: user.role === "OWNER" ? lease.c : undefined,
    names: { owner: lease.c.ownerName, tenant: lease.c.tenantName },
    missing: { OWNER: missingFields("OWNER", lease.fields).map((f) => f.label), TENANT: missingFields("TENANT", lease.fields).map((f) => f.label) },
    sections: leaseSections(lease.c, lease.fields),
    signatures: sigs.map((s) => ({ role: s.role, signerName: s.signerName, signedAt: s.signedAt })),
  });
});

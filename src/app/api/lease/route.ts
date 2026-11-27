import { requireRole } from "@/lib/auth";
import { route } from "@/lib/http";
import { getLease } from "@/lib/lease/store";
import { LEASE_FIELDS, leaseSections, missingFields } from "@/lib/lease/template";
import { signaturesOf } from "@/lib/signing";

export const GET = route(async () => {
  const user = await requireRole("OWNER", "TENANT");
  const lease = await getLease();
  const sigs = await signaturesOf("LEASE", lease.id);
  return Response.json({
    role: user.role,
    locked: !!lease.lockedAt,
    hasPdf: !!lease.pdfKey,
    fieldDefs: LEASE_FIELDS,
    fields: lease.fields,
    conditions: user.role === "OWNER" ? lease.c : undefined,
    names: { owner: lease.c.ownerName, tenant: lease.c.tenantName },
    missing: { OWNER: missingFields("OWNER", lease.fields).map((f) => f.label), TENANT: missingFields("TENANT", lease.fields).map((f) => f.label) },
    sections: leaseSections(lease.c, lease.fields),
    signatures: sigs.map((s) => ({ role: s.role, signerName: s.signerName, signedAt: s.signedAt })),
  });
});

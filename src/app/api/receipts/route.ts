import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { getLease } from "@/lib/lease/store";
import { toCents } from "@/lib/receipt/amounts";
import { issueReceipt } from "@/lib/receipt/issue";
import { leaseIdFrom } from "@/lib/lease-param";

/** Quittances émises (les deux parties) + montants par défaut issus du bail. */
export const GET = route(async (req: Request) => {
  const user = await requireRole("OWNER", "TENANT");
  const lease = await getLease(user, leaseIdFrom(req));
  const receipts = await db.rentReceipt.findMany({ where: { leaseId: lease.id, pdfKey: { not: null } }, orderBy: { period: "desc" } });
  return Response.json({
    leaseSigned: !!lease.lockedAt,
    defaults: user.role === "OWNER" ? { rentCents: toCents(lease.c.rent), chargesCents: toCents(lease.c.charges) } : undefined,
    receipts: receipts.map((r) => ({
      id: r.id,
      period: r.period,
      firstDay: r.firstDay,
      lastDay: r.lastDay,
      rentCents: r.rentCents,
      chargesCents: r.chargesCents,
      paidOn: r.paidOn,
      issuedAt: r.issuedAt,
      emailedTo: user.role === "OWNER" ? r.emailedTo : undefined,
      emailedAt: r.emailedAt,
    })),
  });
});

/** Le bailleur a reçu le virement : crée la quittance et l'envoie au locataire. */
export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) throw new HttpError(400, "Requête invalide");
  const { receipt, emailError } = await issueReceipt(await getLease(user, leaseIdFrom(req)), {
    period: body.period,
    paidOn: body.paidOn,
    firstDay: body.firstDay,
    lastDay: body.lastDay,
    rent: body.rent,
    charges: body.charges,
  });
  return Response.json({ ok: true, id: receipt.id, emailedTo: receipt.emailedTo, emailError }, { status: 201 });
});

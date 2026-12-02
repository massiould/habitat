import { checkInitialsImage, requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { getLease, leaseContent, tenantOf } from "@/lib/lease/store";
import { missingFields } from "@/lib/lease/template";
import { finalizeLeaseIfReady } from "@/lib/lease/ready";
import { checkSignatureImage, clientInfo, mentionMatches, recordSignature } from "@/lib/signing";
import { leaseIdFrom } from "@/lib/lease-param";

export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER", "TENANT");
  const body = await req.json();
  const lease = await getLease(user, leaseIdFrom(req));
  if (lease.lockedAt) throw new HttpError(409, "Le bail est déjà signé et verrouillé");
  if (lease.tenants.length === 0) throw new HttpError(422, "Invitez d'abord le locataire");
  const me = user.role === "TENANT" ? tenantOf(lease, user.id) : undefined;
  if (user.role === "TENANT" && !me) throw new HttpError(404, "Aucun bail");
  // les champs de chaque partie : ceux du bailleur, puis ceux de chaque locataire
  const single = lease.tenants.length === 1;
  const missing = [
    ...missingFields("OWNER", lease.owner).map((m) => m.label),
    ...lease.tenants.flatMap((t) => missingFields("TENANT", t.fields).map((m) => (single ? m.label : `${m.label} (${t.name})`))),
  ];
  if (missing.length) throw new HttpError(422, `Champs à compléter : ${missing.join(", ")}`);
  if (!mentionMatches(body.mention, "Lu et approuvé")) throw new HttpError(422, "Recopiez la mention « Lu et approuvé »");
  const signerName = String(body.signerName ?? "").trim();
  if (!signerName) throw new HttpError(422, "Indiquez votre nom");
  const imagePng = checkSignatureImage(body.imagePng);
  // initiales : apposées en bas de chaque page du PDF
  const initialsPng = user.initialsPng ?? (body.initialsPng ? checkInitialsImage(body.initialsPng) : null);
  if (!initialsPng) throw new HttpError(422, "Dessinez vos initiales (elles figureront en bas de chaque page)");
  if (!user.initialsPng) await db.user.update({ where: { id: user.id }, data: { initialsPng } });
  await recordSignature({
    docType: "LEASE",
    docId: lease.id,
    role: user.role,
    userId: user.role === "TENANT" ? user.id : undefined,
    signerName,
    mention: "Lu et approuvé",
    imagePng,
    ...clientInfo(req),
    content: leaseContent(lease),
  });
  const res = await finalizeLeaseIfReady(lease);
  return Response.json({ ok: true, ...res });
});

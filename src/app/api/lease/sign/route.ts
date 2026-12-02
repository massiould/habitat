import { checkInitialsImage, requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { getLease, leaseContent } from "@/lib/lease/store";
import { missingFields } from "@/lib/lease/template";
import { finalizeLeaseIfReady } from "@/lib/lease/ready";
import { checkSignatureImage, clientInfo, mentionMatches, recordSignature } from "@/lib/signing";
import { leaseIdFrom } from "@/lib/lease-param";

export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER", "TENANT");
  const body = await req.json();
  const lease = await getLease(user, leaseIdFrom(req));
  if (lease.lockedAt) throw new HttpError(409, "Le bail est déjà signé et verrouillé");
  const missing = [...missingFields("OWNER", lease.fields), ...missingFields("TENANT", lease.fields)];
  if (missing.length) throw new HttpError(422, `Champs à compléter : ${missing.map((m) => m.label).join(", ")}`);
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
    signerName,
    mention: "Lu et approuvé",
    imagePng,
    ...clientInfo(req),
    content: leaseContent(lease),
  });
  const res = await finalizeLeaseIfReady(lease);
  return Response.json({ ok: true, ...res });
});

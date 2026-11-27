import { requireRole } from "@/lib/auth";
import { HttpError, route } from "@/lib/http";
import { getLease, leaseContent } from "@/lib/lease/store";
import { missingFields } from "@/lib/lease/template";
import { finalizeLease } from "@/lib/lease/finalize";
import { bothSigned, checkSignatureImage, clientInfo, mentionMatches, recordSignature } from "@/lib/signing";

export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER", "TENANT");
  const body = await req.json();
  const lease = await getLease();
  if (lease.lockedAt) throw new HttpError(409, "Le bail est déjà signé et verrouillé");
  const missing = [...missingFields("OWNER", lease.fields), ...missingFields("TENANT", lease.fields)];
  if (missing.length) throw new HttpError(422, `Champs à compléter : ${missing.map((m) => m.label).join(", ")}`);
  if (!mentionMatches(body.mention, "Lu et approuvé")) throw new HttpError(422, "Recopiez la mention « Lu et approuvé »");
  const signerName = String(body.signerName ?? "").trim();
  if (!signerName) throw new HttpError(422, "Indiquez votre nom");
  await recordSignature({
    docType: "LEASE",
    docId: lease.id,
    role: user.role,
    signerName,
    mention: "Lu et approuvé",
    imagePng: checkSignatureImage(body.imagePng),
    ...clientInfo(req),
    content: leaseContent(lease),
  });
  if (await bothSigned("LEASE", lease.id)) {
    try {
      const res = await finalizeLease(lease.id);
      if (res?.emailError) return Response.json({ ok: true, emailError: "Signature enregistrée et PDF créé, mais l'envoi par email a échoué. Le PDF reste téléchargeable ; le bailleur peut renvoyer l'email depuis le tableau de bord." });
    } catch (e) {
      console.error(e);
      return Response.json({ ok: true, pdfError: "Signature enregistrée, mais la création du PDF a échoué. Le bailleur peut la relancer depuis le tableau de bord." });
    }
  }
  return Response.json({ ok: true });
});

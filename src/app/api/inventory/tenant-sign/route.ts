import { checkInitialsImage, requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { getInventory, inventoryContent } from "@/lib/inventory/store";
import { finalizeInventoryIfReady } from "@/lib/inventory/ready";
import { checkSignatureImage, clientInfo, mentionMatches, recordSignature } from "@/lib/signing";
import { leaseIdFrom } from "@/lib/lease-param";

/**
 * Le locataire relit et signe l'état des lieux depuis son propre compte (connecté avec son
 * mot de passe personnel et son email vérifié). Remplace une éventuelle signature antérieure.
 */
export const POST = route(async (req: Request) => {
  const user = await requireRole("TENANT");
  const b = await req.json();
  const inv = await getInventory(user, leaseIdFrom(req));
  if (inv.entreeLockedAt) throw new HttpError(409, "L'état des lieux est déjà signé et verrouillé");
  if (!inv.v["ident.datetime"] || !inv.v["sign.entree.place"]) throw new HttpError(409, "Le bailleur doit d'abord compléter l'état des lieux");
  if (!mentionMatches(b.mention, "Certifié exact")) throw new HttpError(422, "Recopiez la mention « Certifié exact »");
  const signerName = String(b.signerName ?? "").trim();
  if (!signerName) throw new HttpError(422, "Indiquez votre nom");
  const imagePng = checkSignatureImage(b.imagePng);
  const initialsPng = user.initialsPng ?? (b.initialsPng ? checkInitialsImage(b.initialsPng) : null);
  if (!initialsPng) throw new HttpError(422, "Dessinez vos initiales (elles figureront en bas de chaque page)");
  if (!user.initialsPng) await db.user.update({ where: { id: user.id }, data: { initialsPng } });
  await recordSignature({
    docType: "INVENTORY",
    docId: inv.id,
    phase: "ENTREE",
    role: "TENANT",
    userId: user.id,
    signerName,
    mention: "Certifié exact",
    imagePng,
    ...clientInfo(req),
    content: await inventoryContent(inv),
    // connecté avec son mot de passe personnel (email vérifié)
    passwordVerified: true,
  });
  const res = await finalizeInventoryIfReady(inv);
  return Response.json({ ok: true, ...res });
});

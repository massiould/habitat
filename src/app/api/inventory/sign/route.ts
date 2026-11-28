import { checkInitialsImage, ownerUser, partiesInitials, requireRole, verifyTenantPassword } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { getInventory } from "@/lib/inventory/store";
import { finalizeInventory } from "@/lib/inventory/finalize";
import { bothSigned, checkSignatureImage, clientInfo, mentionMatches, recordSignature } from "@/lib/signing";

const bare = (n: string) => n.replace(/^(Madame|Monsieur|Mme|M\.)\s+/i, "").toLowerCase().replace(/\s+/g, " ").trim();

export const POST = route(async (req: Request) => {
  await requireRole("OWNER");
  const b = await req.json();
  const role = b.role === "TENANT" ? "TENANT" : b.role === "OWNER" ? "OWNER" : null;
  if (!role) throw new HttpError(400, "Rôle invalide");
  let inv = await getInventory();
  if (inv.entreeLockedAt) throw new HttpError(409, "Déjà signé et verrouillé");
  const missing = [];
  if (!inv.v["ident.datetime"]) missing.push("date et heure (étape 1)");
  if (!inv.v["sign.entree.place"]) missing.push("lieu de signature");
  if (missing.length) throw new HttpError(422, `À compléter : ${missing.join(", ")}`);
  if (!mentionMatches(b.mention, "Certifié exact")) throw new HttpError(422, "Recopiez la mention « Certifié exact »");
  const signerName = String(b.signerName ?? "").trim();
  if (!signerName) throw new HttpError(422, "Indiquez le nom du signataire");
  const imagePng = checkSignatureImage(b.imagePng);
  // initiales de la partie qui signe (réutilisées si déjà données pour le bail)
  const party = role === "OWNER" ? await ownerUser() : await db.user.findFirst({ where: { role, active: true } });
  if (!party) throw new HttpError(409, role === "TENANT" ? "Aucun accès locataire" : "Compte bailleur introuvable");
  const onFile = (await partiesInitials())[role];
  const initialsPng = onFile ?? (b.initialsPng ? checkInitialsImage(b.initialsPng) : null);
  if (!initialsPng) throw new HttpError(422, "Dessinez les initiales (elles figureront en bas de chaque page)");

  let passwordVerified = false;
  if (role === "TENANT") {
    if (!(await verifyTenantPassword(String(b.tenantPassword ?? "")))) throw new HttpError(401, "Mot de passe du locataire incorrect");
    passwordVerified = true;
  }

  if (role === "OWNER" && bare(signerName) !== bare(inv.c.ownerName) && inv.v["parties.ownerRep"] !== signerName) {
    await db.$executeRaw`UPDATE "Inventory" SET "values" = "values" || ${JSON.stringify({ "parties.ownerRep": signerName })}::jsonb WHERE id = ${inv.id}`;
    // la modification invalide une éventuelle signature du locataire déjà posée
    await db.signature.deleteMany({ where: { docType: "INVENTORY", docId: inv.id, phase: "ENTREE" } });
    inv = await getInventory();
  }

  if (!onFile) await db.user.update({ where: { id: party.id }, data: { initialsPng } });

  const photoKeys = (await db.photo.findMany({ where: { inventoryId: inv.id, phase: "ENTREE" }, select: { r2Key: true }, orderBy: { r2Key: "asc" } })).map((p) => p.r2Key);
  await recordSignature({
    docType: "INVENTORY",
    docId: inv.id,
    phase: "ENTREE",
    role,
    signerName,
    mention: "Certifié exact",
    imagePng,
    ...clientInfo(req),
    content: { structure: inv.s, values: inv.v, photoKeys },
    passwordVerified,
  });
  if (await bothSigned("INVENTORY", inv.id, "ENTREE")) {
    try {
      const res = await finalizeInventory(inv.id);
      if (res?.emailError) return Response.json({ ok: true, emailError: "Signature enregistrée et PDF créé, mais l'envoi par email a échoué. Le PDF reste téléchargeable ; le bailleur peut renvoyer l'email depuis le tableau de bord." });
    } catch (e) {
      console.error(e);
      return Response.json({ ok: true, pdfError: "Signature enregistrée, mais la création du PDF a échoué. Le bailleur peut la relancer depuis le tableau de bord." });
    }
  }
  return Response.json({ ok: true });
});

import { checkInitialsImage, leaseOwners, partiesInitials, requireRole, verifyTenantPassword } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { getInventory } from "@/lib/inventory/store";
import { finalizeInventoryIfReady } from "@/lib/inventory/ready";
import { checkSignatureImage, clientInfo, mentionMatches, recordSignature } from "@/lib/signing";
import { leaseIdFrom } from "@/lib/lease-param";

const bare = (n: string) => n.replace(/^(Madame|Monsieur|Mme|M\.)\s+/i, "").toLowerCase().replace(/\s+/g, " ").trim();

export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const b = await req.json();
  const role = b.role === "TENANT" ? "TENANT" : b.role === "OWNER" ? "OWNER" : null;
  if (!role) throw new HttpError(400, "Rôle invalide");
  let inv = await getInventory(user, leaseIdFrom(req));
  if (inv.entreeLockedAt) throw new HttpError(409, "Déjà signé et verrouillé");
  const missing = [];
  if (!inv.v["ident.datetime"]) missing.push("date et heure (étape 1)");
  if (!inv.v["sign.entree.place"]) missing.push("lieu de signature");
  if (missing.length) throw new HttpError(422, `À compléter : ${missing.join(", ")}`);
  if (!mentionMatches(b.mention, "Certifié exact")) throw new HttpError(422, "Recopiez la mention « Certifié exact »");
  const signerName = String(b.signerName ?? "").trim();
  if (!signerName) throw new HttpError(422, "Indiquez le nom du signataire");
  const imagePng = checkSignatureImage(b.imagePng);
  // locataire qui signe sur place : désigné, ou le seul locataire du bail
  let tenantUserId: string | null = null;
  if (role === "TENANT") {
    const chosen = typeof b.tenantUserId === "string" && b.tenantUserId ? b.tenantUserId : inv.tenants.length === 1 ? inv.tenants[0].userId : null;
    if (!inv.tenants.some((t) => t.userId)) throw new HttpError(409, "Aucun accès locataire");
    if (!chosen || !inv.tenants.some((t) => t.userId === chosen)) throw new HttpError(422, "Choisissez le locataire qui signe");
    tenantUserId = chosen;
  }
  const party = role === "OWNER" ? (await leaseOwners(inv))[0] : await db.user.findFirst({ where: { id: tenantUserId!, active: true } });
  if (!party) throw new HttpError(409, role === "TENANT" ? "Aucun accès locataire" : "Compte bailleur introuvable");
  // initiales de la partie qui signe (réutilisées si déjà données pour le bail)
  const ini = await partiesInitials(inv);
  const onFile = role === "OWNER" ? ini.OWNER : ini.TENANTS[inv.tenants.findIndex((t) => t.userId === tenantUserId)];
  const initialsPng = onFile ?? (b.initialsPng ? checkInitialsImage(b.initialsPng) : null);
  if (!initialsPng) throw new HttpError(422, "Dessinez les initiales (elles figureront en bas de chaque page)");

  let passwordVerified = false;
  if (role === "TENANT") {
    if (!(await verifyTenantPassword(party.id, String(b.tenantPassword ?? "")))) throw new HttpError(401, "Mot de passe du locataire incorrect");
    passwordVerified = true;
  }

  if (role === "OWNER" && bare(signerName) !== bare(inv.c.ownerName) && inv.v["parties.ownerRep"] !== signerName) {
    await db.$executeRaw`UPDATE "Inventory" SET "values" = "values" || ${JSON.stringify({ "parties.ownerRep": signerName })}::jsonb WHERE id = ${inv.id}`;
    // la modification invalide une éventuelle signature du locataire déjà posée
    await db.signature.deleteMany({ where: { docType: "INVENTORY", docId: inv.id, phase: "ENTREE" } });
    inv = await getInventory(user, inv.leaseId);
  }

  if (!onFile) await db.user.update({ where: { id: party.id }, data: { initialsPng } });

  const photoKeys = (await db.photo.findMany({ where: { inventoryId: inv.id, phase: "ENTREE" }, select: { r2Key: true }, orderBy: { r2Key: "asc" } })).map((p) => p.r2Key);
  await recordSignature({
    docType: "INVENTORY",
    docId: inv.id,
    phase: "ENTREE",
    role,
    userId: tenantUserId ?? undefined,
    signerName,
    mention: "Certifié exact",
    imagePng,
    ...clientInfo(req),
    content: { structure: inv.s, values: inv.v, photoKeys },
    passwordVerified,
  });
  const res = await finalizeInventoryIfReady(inv);
  return Response.json({ ok: true, ...res });
});

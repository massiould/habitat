// Structure d'état des lieux et annexes d'un bien (filtre de compte via getProperty).
import { createId } from "@paralleldrive/cuid2";
import { accountKey, accountIdsOf, type Actor } from "./access";
import { db } from "./db";
import { realDeps, type Deps } from "./deliver";
import { HttpError } from "./http";
import { checkRooms, checkStructure } from "./inventory/template";
import { getProperty } from "./property-store";

/**
 * Enregistre le modèle du bien (`structure`) ou les pièces d'une chambre (`unitId` + `rooms`).
 * Les états des lieux existants ne changent pas : seuls les baux créés ensuite reprennent la structure.
 */
export async function saveInventoryTemplate(actor: Actor, propertyId: string, body: unknown): Promise<void> {
  const p = await getProperty(actor, propertyId);
  const b = (typeof body === "object" && body !== null ? body : {}) as { structure?: unknown; unitId?: unknown; rooms?: unknown };
  if (b.unitId !== undefined) {
    const unit = typeof b.unitId === "string" ? p.units.find((u) => u.id === b.unitId) : undefined;
    if (!unit) throw new HttpError(404, "Chambre introuvable");
    await db.unit.update({ where: { id: unit.id }, data: { rooms: checkRooms(b.rooms) } });
    return;
  }
  if (b.structure === undefined) throw new HttpError(422, "Structure manquante");
  await db.property.update({ where: { id: p.id }, data: { inventoryTemplate: checkStructure(b.structure) } });
}

export const MAX_ANNEX_BYTES = 10 * 1024 * 1024;

export async function listAnnexes(actor: Actor, propertyId: string) {
  const p = await getProperty(actor, propertyId);
  const rows = await db.annex.findMany({ where: { propertyId: p.id }, orderBy: { position: "asc" } });
  return rows.map((a) => ({ id: a.id, title: a.title, position: a.position }));
}

/** Ajoute une annexe PDF au bien : stockée sous le compte, placée en dernier. */
export async function addAnnex(
  actor: Actor,
  propertyId: string,
  input: { title: unknown; bytes: Uint8Array },
  deps: Deps = realDeps,
): Promise<{ id: string }> {
  const p = await getProperty(actor, propertyId);
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title || title.length > 120) throw new HttpError(422, "Titre obligatoire (120 caractères au plus)");
  const { bytes } = input;
  if (bytes.byteLength > MAX_ANNEX_BYTES) throw new HttpError(422, "Fichier trop lourd (10 Mo au plus)");
  if (Buffer.from(bytes.subarray(0, 5)).toString("latin1") !== "%PDF-") throw new HttpError(422, "Le fichier doit être un PDF");
  const r2Key = accountKey(p.accountId, `properties/${p.id}/annexes/${createId()}.pdf`);
  await deps.putObject(r2Key, bytes, "application/pdf");
  const last = await db.annex.aggregate({ where: { propertyId: p.id }, _max: { position: true } });
  const a = await db.annex.create({ data: { title, position: (last._max.position ?? 0) + 1, r2Key, propertyId: p.id } });
  return { id: a.id };
}

/** Retire l'annexe des prochains baux. L'objet R2 reste : un bail signé l'a déjà intégré à son PDF. */
export async function removeAnnex(actor: Actor, propertyId: string, annexId: unknown): Promise<void> {
  const p = await getProperty(actor, propertyId);
  const a = typeof annexId === "string" ? await db.annex.findFirst({ where: { id: annexId, propertyId: p.id } }) : null;
  if (!a) throw new HttpError(404, "Annexe introuvable");
  await db.annex.delete({ where: { id: a.id } });
}

/** Annexe téléchargeable par un bailleur du compte, sinon 404. */
export async function annexForDownload(actor: Actor, annexId: string) {
  if (actor.role !== "OWNER") throw new HttpError(403, "Accès refusé");
  const a = await db.annex.findFirst({
    where: { id: annexId, propertyId: { not: null } },
  });
  const p = a?.propertyId
    ? await db.property.findFirst({ where: { id: a.propertyId, accountId: { in: await accountIdsOf(actor.id) } }, select: { id: true } })
    : null;
  if (!a || !p) throw new HttpError(404, "Annexe introuvable");
  return a;
}

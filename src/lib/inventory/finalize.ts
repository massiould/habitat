import { db } from "../db";
import { emailPdf, errorMessage, realDeps, storePdf, type Deps } from "../deliver";
import { signaturesOf } from "../signing";
import { stampInitials } from "../pdf/merge";
import { partiesInitials, tenantContacts } from "../auth";
import { accountKey } from "../access";
import type { FinalizeResult } from "../lease/finalize";
import type { InventoryView } from "./store";
import { renderInventoryPdf } from "./pdf";

export async function finalizeInventory(inv: InventoryView, deps: Deps = realDeps): Promise<FinalizeResult | undefined> {
  const id = inv.id;
  const claimed = await db.inventory.updateMany({ where: { id, entreeLockedAt: null, entreePdfKey: null }, data: { entreeLockedAt: new Date() } });
  if (claimed.count === 0) return undefined;
  let bytes: Uint8Array;
  try {
    bytes = await produce(inv, deps);
  } catch (e) {
    await db.inventory.update({ where: { id }, data: { entreeLockedAt: null } });
    throw e;
  }
  try {
    await sendInventory(inv, bytes, deps);
    return {};
  } catch (e) {
    console.error(e);
    return { emailError: errorMessage(e) };
  }
}

async function produce(inv: InventoryView, deps: Deps): Promise<Uint8Array> {
  const id = inv.id;
  const photos = await db.photo.findMany({ where: { inventoryId: id, phase: "ENTREE" }, orderBy: { takenAt: "asc" } });
  const withBytes = [];
  for (const p of photos) withBytes.push({ ...p, bytes: await deps.getObject(p.r2Key) });
  const signatures = await signaturesOf("INVENTORY", id, "ENTREE");
  const rendered = await renderInventoryPdf({ structure: inv.s, values: inv.v, conditions: inv.c, tenants: inv.tenants }, withBytes, signatures);
  const ini = await partiesInitials(inv);
  const bytes = await stampInitials(rendered, [ini.OWNER ?? "", ...ini.TENANTS.map((x) => x ?? "")]);
  const key = accountKey(inv.accountId, `inventories/${id}/edl-entree.pdf`);
  await storePdf(deps, key, bytes);
  await db.inventory.update({ where: { id }, data: { entreePdfKey: key } });
  return bytes;
}

async function sendInventory(inv: InventoryView, bytes: Uint8Array, deps: Deps) {
  const contacts = await tenantContacts(inv);
  await emailPdf(deps, {
    to: [
      { email: inv.ownerEmail, name: inv.c.ownerName },
      // un seul locataire : salué par le nom du bail, comme avant
      ...contacts.map((t) => ({ email: t.email, name: contacts.length === 1 ? inv.c.tenantName : t.name })),
    ],
    subject: "Votre état des lieux d'entrée signé",
    lead: `L'état des lieux d'entrée et l'inventaire du mobilier ont été signés par ${inv.tenants.length > 1 ? "toutes les parties" : "les deux parties"}. Le document comprend les photographies datées de chaque pièce.`,
    address: inv.c.edlAddress,
    paragraphs: [
      "Rappel : le locataire peut demander à compléter l'état des lieux dans les 10 jours suivant l'entrée, et pendant le premier mois de chauffe pour les éléments de chauffage.",
    ],
    filename: "État des lieux d'entrée.pdf",
    leaseId: inv.leaseId,
    bytes,
  });
}

/** Renvoi manuel de l'email de l'état des lieux signé (depuis le tableau de bord). */
export async function emailInventory(inv: InventoryView, deps: Deps = realDeps): Promise<void> {
  if (!inv.entreePdfKey) throw new Error("L'état des lieux n'est pas encore signé");
  await sendInventory(inv, new Uint8Array(await deps.getObject(inv.entreePdfKey)), deps);
}

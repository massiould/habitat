import { db } from "../db";
import { emailPdf, errorMessage, realDeps, storePdf, type Deps } from "../deliver";
import { signaturesOf } from "../signing";
import { stampInitials } from "../pdf/merge";
import { partiesInitials } from "../auth";
import type { FinalizeResult } from "../lease/finalize";
import { getInventory } from "./store";
import { renderInventoryPdf } from "./pdf";

export async function finalizeInventory(id: string, deps: Deps = realDeps): Promise<FinalizeResult | undefined> {
  const claimed = await db.inventory.updateMany({ where: { id, entreeLockedAt: null, entreePdfKey: null }, data: { entreeLockedAt: new Date() } });
  if (claimed.count === 0) return undefined;
  let bytes: Uint8Array;
  try {
    bytes = await produce(id, deps);
  } catch (e) {
    await db.inventory.update({ where: { id }, data: { entreeLockedAt: null } });
    throw e;
  }
  try {
    await sendInventory(bytes, deps);
    return {};
  } catch (e) {
    console.error(e);
    return { emailError: errorMessage(e) };
  }
}

async function produce(id: string, deps: Deps): Promise<Uint8Array> {
  const inv = await getInventory();
  const photos = await db.photo.findMany({ where: { inventoryId: id, phase: "ENTREE" }, orderBy: { takenAt: "asc" } });
  const withBytes = [];
  for (const p of photos) withBytes.push({ ...p, bytes: await deps.getObject(p.r2Key) });
  const signatures = await signaturesOf("INVENTORY", id, "ENTREE");
  const rendered = await renderInventoryPdf({ structure: inv.s, values: inv.v, conditions: inv.c }, withBytes, signatures);
  const ini = await partiesInitials();
  const bytes = await stampInitials(rendered, [ini.OWNER ?? "", ini.TENANT ?? ""]);
  const key = `inventories/${id}/edl-entree.pdf`;
  await storePdf(deps, key, bytes);
  await db.inventory.update({ where: { id }, data: { entreePdfKey: key } });
  return bytes;
}

async function sendInventory(bytes: Uint8Array, deps: Deps) {
  const inv = await getInventory();
  const lease = await db.lease.findUniqueOrThrow({ where: { id: inv.leaseId } });
  const owner = (lease.ownerFields ?? {}) as Record<string, string>;
  const tenant = (lease.tenantFields ?? {}) as Record<string, string>;
  await emailPdf(deps, {
    to: [
      { email: owner.ownerEmail ?? "", name: inv.c.ownerName },
      { email: tenant.tenantEmail ?? "", name: inv.c.tenantName },
    ],
    subject: "Votre état des lieux d'entrée signé",
    lead: "L'état des lieux d'entrée et l'inventaire du mobilier ont été signés par les deux parties. Le document comprend les photographies datées de chaque pièce.",
    address: inv.c.edlAddress,
    paragraphs: [
      "Rappel : le locataire peut demander à compléter l'état des lieux dans les 10 jours suivant l'entrée, et pendant le premier mois de chauffe pour les éléments de chauffage.",
    ],
    filename: "État des lieux d'entrée.pdf",
    bytes,
  });
}

/** Renvoi manuel de l'email de l'état des lieux signé (depuis le tableau de bord). */
export async function emailInventory(deps: Deps = realDeps): Promise<void> {
  const inv = await getInventory();
  if (!inv.entreePdfKey) throw new Error("L'état des lieux n'est pas encore signé");
  await sendInventory(new Uint8Array(await deps.getObject(inv.entreePdfKey)), deps);
}

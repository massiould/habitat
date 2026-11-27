import { db } from "../db";
import { realDeps, storeAndMail, type DeliverOptions, type Deps } from "../deliver";
import { signaturesOf } from "../signing";
import { getInventory } from "./store";
import { renderInventoryPdf } from "./pdf";

export async function finalizeInventory(id: string, deps: Deps = realDeps, opts: DeliverOptions = {}): Promise<void> {
  const claimed = await db.inventory.updateMany({ where: { id, entreeLockedAt: null, entreePdfKey: null }, data: { entreeLockedAt: new Date() } });
  if (claimed.count === 0) return;
  try {
    await produce(id, deps, opts);
  } catch (e) {
    await db.inventory.update({ where: { id }, data: { entreeLockedAt: null } });
    throw e;
  }
}

async function produce(id: string, deps: Deps, opts: DeliverOptions) {
  const inv = await getInventory();
  const lease = await db.lease.findUniqueOrThrow({ where: { id: inv.leaseId } });
  const photos = await db.photo.findMany({ where: { inventoryId: id, phase: "ENTREE" }, orderBy: { takenAt: "asc" } });
  const withBytes = [];
  for (const p of photos) withBytes.push({ ...p, bytes: await deps.getObject(p.r2Key) });
  const signatures = await signaturesOf("INVENTORY", id, "ENTREE");
  const bytes = await renderInventoryPdf({ structure: inv.s, values: inv.v, conditions: inv.c }, withBytes, signatures);
  const key = `inventories/${id}/edl-entree.pdf`;
  const tenantFields = (lease.tenantFields ?? {}) as Record<string, string>;
  const contact = inv.v["parties.tenantContact"] ?? "";
  const tenantEmail = tenantFields.tenantEmail || (contact.match(/[^\s/]+@[^\s/]+/)?.[0] ?? "");
  await storeAndMail(deps, opts, {
    key,
    bytes,
    filename: "État des lieux d'entrée.pdf",
    to: [tenantEmail, process.env.OWNER_EMAIL ?? ""],
    subject: "État des lieux d'entrée et inventaire",
    intro: `Bonjour,\n\nL'état des lieux d'entrée et l'inventaire du mobilier du logement situé ${inv.c.edlAddress} ont été signés par les deux parties. Le document comprend les photographies datées de chaque pièce.\n\nRappel : le locataire peut demander à compléter l'état des lieux dans les 10 jours suivant l'entrée (et pendant le premier mois de chauffe pour les éléments de chauffage).`,
  });
  await db.inventory.update({ where: { id }, data: { entreePdfKey: key } });
}

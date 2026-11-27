import { db } from "../db";
import { realDeps, storePdf, type Deps } from "../deliver";
import { signaturesOf } from "../signing";
import { getInventory } from "./store";
import { renderInventoryPdf } from "./pdf";

export async function finalizeInventory(id: string, deps: Deps = realDeps): Promise<void> {
  const claimed = await db.inventory.updateMany({ where: { id, entreeLockedAt: null, entreePdfKey: null }, data: { entreeLockedAt: new Date() } });
  if (claimed.count === 0) return;
  try {
    await produce(id, deps);
  } catch (e) {
    await db.inventory.update({ where: { id }, data: { entreeLockedAt: null } });
    throw e;
  }
}

async function produce(id: string, deps: Deps) {
  const inv = await getInventory();
  const photos = await db.photo.findMany({ where: { inventoryId: id, phase: "ENTREE" }, orderBy: { takenAt: "asc" } });
  const withBytes = [];
  for (const p of photos) withBytes.push({ ...p, bytes: await deps.getObject(p.r2Key) });
  const signatures = await signaturesOf("INVENTORY", id, "ENTREE");
  const bytes = await renderInventoryPdf({ structure: inv.s, values: inv.v, conditions: inv.c }, withBytes, signatures);
  const key = `inventories/${id}/edl-entree.pdf`;
  await storePdf(deps, key, bytes);
  await db.inventory.update({ where: { id }, data: { entreePdfKey: key } });
}

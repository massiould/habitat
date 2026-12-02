import { accountKey } from "@/lib/access";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { getInventory } from "@/lib/inventory/store";
import { photoSections } from "@/lib/inventory/photos";
import { invalidateSignatures } from "@/lib/signing";
import { leaseIdFrom } from "@/lib/lease-param";

export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const b = await req.json();
  const inv = await getInventory(user, leaseIdFrom(req));
  if (b.inventoryId !== inv.id || b.phase !== "ENTREE" || !photoSections(inv.s).includes(b.sectionKey)) throw new HttpError(400, "Paramètres invalides");
  // nouveau préfixe (par compte) ou ancien (photos déjà enregistrées avant les comptes)
  const prefixes = [accountKey(inv.accountId, `inventories/${inv.id}/ENTREE/${b.sectionKey}/`), `inventories/${inv.id}/ENTREE/${b.sectionKey}/`];
  const prefix = typeof b.key === "string" ? prefixes.find((p) => b.key.startsWith(p)) : undefined;
  if (!prefix || !/^[a-z0-9]+\.jpg$/.test(b.key.slice(prefix.length))) throw new HttpError(400, "Clé invalide");
  if (inv.entreeLockedAt) throw new HttpError(409, "État des lieux verrouillé");
  const takenAt = new Date(b.takenAt);
  const exists = await db.photo.findUnique({ where: { r2Key: b.key } });
  if (!exists) {
    await db.photo.create({
      data: { inventoryId: inv.id, phase: "ENTREE", sectionKey: b.sectionKey, r2Key: b.key, caption: b.caption ? String(b.caption).slice(0, 200) : null, takenAt: isNaN(+takenAt) ? new Date() : takenAt },
    });
    await invalidateSignatures("INVENTORY", inv.id, "ENTREE");
  }
  return Response.json({ ok: true });
});

export const DELETE = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const { id } = await req.json();
  const inv = await getInventory(user, leaseIdFrom(req));
  if (inv.entreeLockedAt) throw new HttpError(409, "État des lieux verrouillé");
  const r = await db.photo.deleteMany({ where: { id: String(id), inventoryId: inv.id } });
  if (r.count) await invalidateSignatures("INVENTORY", inv.id, "ENTREE");
  return Response.json({ ok: true });
});

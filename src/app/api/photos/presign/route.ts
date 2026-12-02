import { createId } from "@paralleldrive/cuid2";
import { accountKey } from "@/lib/access";
import { requireRole } from "@/lib/auth";
import { HttpError, route } from "@/lib/http";
import { getInventory } from "@/lib/inventory/store";
import { photoSections } from "@/lib/inventory/photos";
import { presignPut } from "@/lib/r2";
import { leaseIdFrom } from "@/lib/lease-param";

export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const { inventoryId, sectionKey, phase } = await req.json();
  const inv = await getInventory(user, leaseIdFrom(req));
  if (inventoryId !== inv.id || phase !== "ENTREE") throw new HttpError(400, "Paramètres invalides");
  if (!photoSections(inv.s).includes(sectionKey)) throw new HttpError(400, "Pièce inconnue");
  if (inv.entreeLockedAt) throw new HttpError(409, "État des lieux verrouillé");
  const key = accountKey(inv.accountId, `inventories/${inv.id}/${phase}/${sectionKey}/${createId()}.jpg`);
  return Response.json({ key, url: await presignPut(key, "image/jpeg") });
});

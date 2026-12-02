import { requireRole } from "@/lib/auth";
import { HttpError, route } from "@/lib/http";
import { getInventory } from "@/lib/inventory/store";
import { presignGet } from "@/lib/r2";
import { leaseIdFrom } from "@/lib/lease-param";

export const GET = route(async (req: Request) => {
  const user = await requireRole("OWNER", "TENANT");
  const inv = await getInventory(user, leaseIdFrom(req));
  if (!inv.entreePdfKey) throw new HttpError(404, "Pas encore de PDF");
  return Response.redirect(await presignGet(inv.entreePdfKey, 300, "Etat des lieux d'entree.pdf"), 302);
});

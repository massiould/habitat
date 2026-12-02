import { partiesInitials, requireRole } from "@/lib/auth";
import { HttpError, route } from "@/lib/http";
import { getInventory } from "@/lib/inventory/store";
import { finalizeInventory } from "@/lib/inventory/finalize";
import { bothSigned } from "@/lib/signing";
import { leaseIdFrom } from "@/lib/lease-param";

export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const inv = await getInventory(user, leaseIdFrom(req));
  if (!(await bothSigned("INVENTORY", inv.id, "ENTREE"))) throw new HttpError(409, "Les deux signatures sont nécessaires");
  const ini = await partiesInitials({ id: inv.leaseId, accountId: inv.accountId });
  if (!ini.OWNER || !ini.TENANT) throw new HttpError(409, !ini.OWNER ? "Ajoutez d'abord vos initiales (tableau de bord)" : "Le locataire doit d'abord ajouter ses initiales");
  const res = await finalizeInventory(inv);
  return Response.json({ ok: true, emailError: res?.emailError });
});

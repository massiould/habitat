import { allInitials, missingInitialsMessage, partiesInitials, requireRole } from "@/lib/auth";
import { HttpError, route } from "@/lib/http";
import { getInventory } from "@/lib/inventory/store";
import { finalizeInventory } from "@/lib/inventory/finalize";
import { allSigned, missingSignaturesMessage } from "@/lib/signing";
import { leaseIdFrom } from "@/lib/lease-param";

export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const inv = await getInventory(user, leaseIdFrom(req));
  if (!(await allSigned("INVENTORY", inv.id, inv.tenants.map((t) => t.userId), "ENTREE"))) throw new HttpError(409, await missingSignaturesMessage("INVENTORY", inv.id, inv.tenants, "ENTREE"));
  const ini = await partiesInitials(inv);
  if (!allInitials(ini)) throw new HttpError(409, missingInitialsMessage(inv, ini));
  const res = await finalizeInventory(inv);
  return Response.json({ ok: true, emailError: res?.emailError });
});

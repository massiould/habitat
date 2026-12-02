import { requireRole } from "@/lib/auth";
import { getInventory } from "@/lib/inventory/store";
import { HttpError, route } from "@/lib/http";
import { emailInventory } from "@/lib/inventory/finalize";
import { errorMessage } from "@/lib/deliver";
import { leaseIdFrom } from "@/lib/lease-param";

/** Renvoie par email l'état des lieux signé au bailleur et au locataire. */
export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const inv = await getInventory(user, leaseIdFrom(req));
  try {
    await emailInventory(inv);
  } catch (e) {
    throw new HttpError(502, `Envoi impossible : ${errorMessage(e)}`);
  }
  return Response.json({ ok: true });
});

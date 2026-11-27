import { requireRole } from "@/lib/auth";
import { HttpError, route } from "@/lib/http";
import { emailInventory } from "@/lib/inventory/finalize";
import { errorMessage } from "@/lib/deliver";

/** Renvoie par email l'état des lieux signé au bailleur et au locataire. */
export const POST = route(async () => {
  await requireRole("OWNER");
  try {
    await emailInventory();
  } catch (e) {
    throw new HttpError(502, `Envoi impossible : ${errorMessage(e)}`);
  }
  return Response.json({ ok: true });
});

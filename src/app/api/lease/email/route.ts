import { requireRole } from "@/lib/auth";
import { HttpError, route } from "@/lib/http";
import { getLease } from "@/lib/lease/store";
import { emailLease } from "@/lib/lease/finalize";
import { errorMessage } from "@/lib/deliver";
import { leaseIdFrom } from "@/lib/lease-param";

/** Renvoie par email le bail signé au bailleur et au locataire. */
export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const lease = await getLease(user, leaseIdFrom(req));
  try {
    await emailLease(lease);
  } catch (e) {
    throw new HttpError(502, `Envoi impossible : ${errorMessage(e)}`);
  }
  return Response.json({ ok: true });
});

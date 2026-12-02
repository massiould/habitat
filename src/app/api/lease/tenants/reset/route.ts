import { requireRole, resetTenantPassword } from "@/lib/auth";
import { body, route } from "@/lib/http";
import { getLease } from "@/lib/lease/store";
import { leaseIdFrom } from "@/lib/lease-param";

/** Nouveau mot de passe provisoire pour un locataire du bail (affiché une seule fois). */
export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const lease = await getLease(user, leaseIdFrom(req));
  const { userId } = await body(req);
  return Response.json(await resetTenantPassword(lease, userId));
});

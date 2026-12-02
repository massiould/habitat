import { createTenantAccess, requireRole } from "@/lib/auth";
import { route } from "@/lib/http";
import { getLease } from "@/lib/lease/store";
import { leaseIdFrom } from "@/lib/lease-param";

export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  return Response.json(await createTenantAccess(await getLease(user, leaseIdFrom(req))));
});

import { createTenantAccess, requireRole } from "@/lib/auth";
import { route } from "@/lib/http";
import { getLease } from "@/lib/lease/store";

export const POST = route(async () => {
  const user = await requireRole("OWNER");
  return Response.json(await createTenantAccess(await getLease(user)));
});

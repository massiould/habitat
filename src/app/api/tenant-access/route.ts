import { createTenantAccess, requireRole } from "@/lib/auth";
import { route } from "@/lib/http";

export const POST = route(async () => {
  await requireRole("OWNER");
  return Response.json(await createTenantAccess());
});

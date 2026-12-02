import { requireRole } from "@/lib/auth";
import { body, route } from "@/lib/http";
import { createLease } from "@/lib/property-store";

type Ctx = { params: Promise<{ id: string }> };

/** Nouveau bail sur le bien (mode CHAMBRES : `unitId` obligatoire). */
export const POST = route(async (req: Request, ctx: Ctx) => {
  const user = await requireRole("OWNER");
  const { unitId } = await body(req);
  return Response.json(await createLease(user, (await ctx.params).id, unitId));
});

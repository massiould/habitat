import { requireRole } from "@/lib/auth";
import { route } from "@/lib/http";
import { propertyView, updateProperty } from "@/lib/property-store";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (_req: Request, ctx: Ctx) => {
  const user = await requireRole("OWNER");
  return Response.json(await propertyView(user, (await ctx.params).id));
});

export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const user = await requireRole("OWNER");
  await updateProperty(user, (await ctx.params).id, await req.json());
  return Response.json({ ok: true });
});

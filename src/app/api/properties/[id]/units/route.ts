import { requireRole } from "@/lib/auth";
import { route } from "@/lib/http";
import { addUnit, removeUnit, updateUnit } from "@/lib/property-store";

type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (req: Request, ctx: Ctx) => {
  const user = await requireRole("OWNER");
  const { label } = await req.json();
  return Response.json(await addUnit(user, (await ctx.params).id, label));
});

export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const user = await requireRole("OWNER");
  await updateUnit(user, (await ctx.params).id, await req.json());
  return Response.json({ ok: true });
});

export const DELETE = route(async (req: Request, ctx: Ctx) => {
  const user = await requireRole("OWNER");
  const { id } = await req.json();
  await removeUnit(user, (await ctx.params).id, id);
  return Response.json({ ok: true });
});

import { requireRole } from "@/lib/auth";
import { body, route } from "@/lib/http";
import { issueDetail, setStatus } from "@/lib/issues";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (_req: Request, ctx: Ctx) => {
  const user = await requireRole("OWNER", "TENANT");
  return Response.json(await issueDetail(user, (await ctx.params).id));
});

export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const user = await requireRole("OWNER");
  const b = await body(req);
  await setStatus(user, (await ctx.params).id, b.status);
  return Response.json({ ok: true });
});

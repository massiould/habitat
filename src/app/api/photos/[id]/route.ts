import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { presignGet } from "@/lib/r2";

export const GET = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requireRole("OWNER", "TENANT");
  const { id } = await ctx.params;
  const p = await db.photo.findUnique({ where: { id } });
  if (!p) throw new HttpError(404, "Photo introuvable");
  return Response.redirect(await presignGet(p.r2Key, 900), 302);
});

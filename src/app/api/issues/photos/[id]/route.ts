import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { issueFor } from "@/lib/issues";
import { presignGet } from "@/lib/r2";

export const GET = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireRole("OWNER", "TENANT");
  const { id } = await ctx.params;
  const p = await db.issuePhoto.findUnique({ where: { id } });
  if (!p) throw new HttpError(404, "Photo introuvable");
  await issueFor(user, p.issueId).catch((e) => {
    throw e instanceof HttpError && e.status === 404 ? new HttpError(404, "Photo introuvable") : e;
  });
  return Response.redirect(await presignGet(p.r2Key, 900), 302);
});

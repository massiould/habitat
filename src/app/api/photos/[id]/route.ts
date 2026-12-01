import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { getInventory } from "@/lib/inventory/store";
import { presignGet } from "@/lib/r2";

export const GET = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireRole("OWNER", "TENANT");
  const { id } = await ctx.params;
  const p = await db.photo.findUnique({ where: { id } });
  if (!p) throw new HttpError(404, "Photo introuvable");
  const inv = await db.inventory.findUnique({ where: { id: p.inventoryId } });
  if (!inv) throw new HttpError(404, "Photo introuvable");
  await getInventory(user, inv.leaseId).catch((e) => {
    throw e instanceof HttpError && e.status === 404 ? new HttpError(404, "Photo introuvable") : e;
  });
  return Response.redirect(await presignGet(p.r2Key, 900), 302);
});

import { requireRole } from "@/lib/auth";
import { route } from "@/lib/http";
import { annexForDownload } from "@/lib/property-docs";
import { presignGet } from "@/lib/r2";

export const GET = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireRole("OWNER");
  const a = await annexForDownload(user, (await ctx.params).id);
  return Response.redirect(await presignGet(a.r2Key, 300, `${a.title.replace(/[^\p{L}\p{N} ._-]/gu, "").trim() || "annexe"}.pdf`), 302);
});

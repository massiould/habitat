import { requireRole } from "@/lib/auth";
import { route } from "@/lib/http";
import { saveInventoryTemplate } from "@/lib/property-docs";

export const PUT = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireRole("OWNER");
  await saveInventoryTemplate(user, (await ctx.params).id, await req.json());
  return Response.json({ ok: true });
});

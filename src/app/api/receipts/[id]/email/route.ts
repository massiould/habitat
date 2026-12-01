import { requireRole } from "@/lib/auth";
import { route } from "@/lib/http";
import { resendReceipt } from "@/lib/receipt/issue";

/** Renvoie la quittance par email au locataire. */
export const POST = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requireRole("OWNER");
  const { id } = await ctx.params;
  const r = await resendReceipt(id);
  return Response.json({ ok: true, to: r.emailedTo });
});

import { requireRole } from "@/lib/auth";
import { route } from "@/lib/http";
import { db } from "@/lib/db";
import { HttpError } from "@/lib/http";
import { getLease } from "@/lib/lease/store";
import { resendReceipt } from "@/lib/receipt/issue";

/** Renvoie la quittance par email au locataire. */
export const POST = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireRole("OWNER");
  const { id } = await ctx.params;
  const receipt = await db.rentReceipt.findUnique({ where: { id } });
  if (!receipt) throw new HttpError(404, "Quittance introuvable");
  const r = await resendReceipt(await getLease(user, receipt.leaseId), id);
  return Response.json({ ok: true, to: r.emailedTo });
});

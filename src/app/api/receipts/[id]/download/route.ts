import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { presignGet } from "@/lib/r2";
import { getLease } from "@/lib/lease/store";
import { receiptFilename } from "@/lib/receipt/issue";

export const GET = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireRole("OWNER", "TENANT");
  const { id } = await ctx.params;
  const r = await db.rentReceipt.findUnique({ where: { id } });
  if (!r?.pdfKey) throw new HttpError(404, "Quittance introuvable");
  await getLease(user, r.leaseId);
  return Response.redirect(await presignGet(r.pdfKey, 300, receiptFilename(r.period)), 302);
});

import { requireRole } from "@/lib/auth";
import { HttpError, route } from "@/lib/http";
import { getLease } from "@/lib/lease/store";
import { presignGet } from "@/lib/r2";

export const GET = route(async () => {
  const user = await requireRole("OWNER", "TENANT");
  const lease = await getLease(user);
  if (!lease.pdfKey) throw new HttpError(404, "Pas encore de PDF");
  return Response.redirect(await presignGet(lease.pdfKey, 300, "Contrat de location.pdf"), 302);
});

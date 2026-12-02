import { requireRole } from "@/lib/auth";
import { route } from "@/lib/http";
import { getLease } from "@/lib/lease/store";
import { renderLeasePdf } from "@/lib/lease/pdf";
import { signaturesOf } from "@/lib/signing";
import { leaseIdFrom } from "@/lib/lease-param";

export const runtime = "nodejs";

export const GET = route(async (req: Request) => {
  const user = await requireRole("OWNER", "TENANT");
  const lease = await getLease(user, leaseIdFrom(req));
  const bytes = await renderLeasePdf({ conditions: lease.c, fields: lease.fields }, await signaturesOf("LEASE", lease.id));
  return new Response(Buffer.from(bytes), {
    headers: { "content-type": "application/pdf", "content-disposition": 'inline; filename="bail-apercu.pdf"' },
  });
});

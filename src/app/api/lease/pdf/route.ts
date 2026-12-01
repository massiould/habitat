import { requireRole } from "@/lib/auth";
import { route } from "@/lib/http";
import { getLease } from "@/lib/lease/store";
import { renderLeasePdf } from "@/lib/lease/pdf";
import { signaturesOf } from "@/lib/signing";

export const runtime = "nodejs";

export const GET = route(async () => {
  const user = await requireRole("OWNER", "TENANT");
  const lease = await getLease(user);
  const bytes = await renderLeasePdf({ conditions: lease.c, fields: lease.fields }, await signaturesOf("LEASE", lease.id));
  return new Response(Buffer.from(bytes), {
    headers: { "content-type": "application/pdf", "content-disposition": 'inline; filename="bail-apercu.pdf"' },
  });
});

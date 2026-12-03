import { requireRole } from "@/lib/auth";
import { HttpError, route } from "@/lib/http";
import { leaseIdFrom } from "@/lib/lease-param";
import { getLease } from "@/lib/lease/store";
import { createIssue, listIssues, readImages, realIssueDeps } from "@/lib/issues";

export const GET = route(async (req: Request) => {
  const user = await requireRole("OWNER", "TENANT");
  const leaseId = leaseIdFrom(req);
  const issues = await listIssues(user, leaseId);
  if (user.role === "OWNER") return Response.json({ issues });
  return Response.json({ issues, leaseSigned: !!(await getLease(user, leaseId)).lockedAt });
});

export const POST = route(async (req: Request) => {
  const user = await requireRole("TENANT");
  const form = await req.formData().catch(() => {
    throw new HttpError(422, "Requête invalide");
  });
  const photos = await readImages(form, "photos", 5);
  const r = await createIssue(user, leaseIdFrom(req), { category: form.get("category"), title: form.get("title"), description: form.get("description"), photos }, realIssueDeps);
  return Response.json(r, { status: 201 });
});

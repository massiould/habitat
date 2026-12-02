import { inviteTenant, removeTenant, requireRole, tenantAccounts } from "@/lib/auth";
import { body, route } from "@/lib/http";
import { getLease } from "@/lib/lease/store";
import { leaseIdFrom } from "@/lib/lease-param";

/** Locataires du bail et état de leur compte (réservé au bailleur). */
export const GET = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const lease = await getLease(user, leaseIdFrom(req));
  return Response.json({ tenants: await tenantAccounts(lease) });
});

export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const lease = await getLease(user, leaseIdFrom(req));
  const { fullName, email } = await body(req);
  return Response.json(await inviteTenant(lease, { fullName, email }));
});

export const DELETE = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const lease = await getLease(user, leaseIdFrom(req));
  const { userId } = await body(req);
  await removeTenant(lease, userId);
  return Response.json({ ok: true });
});

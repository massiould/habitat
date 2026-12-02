import { inviteTenant, removeTenant, requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { body, route } from "@/lib/http";
import { getLease } from "@/lib/lease/store";
import { leaseIdFrom } from "@/lib/lease-param";

/** Locataires du bail et état de leur compte (réservé au bailleur). */
export const GET = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const lease = await getLease(user, leaseIdFrom(req));
  const ids = lease.tenants.map((t) => t.userId).filter((id): id is string => !!id);
  const users = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, emailVerifiedAt: true, mustChangePassword: true } });
  return Response.json({
    tenants: lease.tenants.map((t) => {
      const u = users.find((x) => x.id === t.userId);
      return {
        userId: t.userId,
        name: t.name,
        email: (u?.emailVerifiedAt ? u.email : null) ?? t.fields.tenantEmail ?? u?.email ?? "",
        emailVerified: !!u?.emailVerifiedAt,
        ownPassword: !!u && !u.mustChangePassword,
      };
    }),
  });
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

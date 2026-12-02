import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { getLease } from "@/lib/lease/store";
import { invalidateSignatures } from "@/lib/signing";
import { CONDITION_KEYS } from "@/lib/lease/template";
import { leaseIdFrom } from "@/lib/lease-param";

export const PATCH = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const changes = (await req.json()) as Record<string, unknown>;
  const lease = await getLease(user, leaseIdFrom(req));
  if (lease.lockedAt) throw new HttpError(409, "Le bail est signé et verrouillé");
  const { solidarity, ...rest } = changes ?? {};
  if (solidarity !== undefined && typeof solidarity !== "boolean") throw new HttpError(422, "Solidarité : oui ou non");
  const next = { ...lease.c } as Record<string, string>;
  for (const [k, v] of Object.entries(rest)) {
    if (!(CONDITION_KEYS as readonly string[]).includes(k)) throw new HttpError(400, `Champ inconnu : ${k}`);
    next[k] = String(v ?? "");
  }
  await db.lease.update({ where: { id: lease.id }, data: { conditions: next, ...(solidarity === undefined ? {} : { solidarity }) } });
  await invalidateSignatures("LEASE", lease.id);
  return Response.json({ ok: true });
});

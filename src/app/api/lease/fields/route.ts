import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { getLease } from "@/lib/lease/store";
import { LEASE_FIELDS } from "@/lib/lease/template";
import { invalidateSignatures } from "@/lib/signing";
import { leaseIdFrom } from "@/lib/lease-param";

export const PATCH = route(async (req: Request) => {
  const user = await requireRole("OWNER", "TENANT");
  const { key, value } = await req.json();
  const def = LEASE_FIELDS.find((f) => f.key === key);
  if (!def) throw new HttpError(400, "Champ inconnu");
  if (def.filledBy !== user.role) throw new HttpError(403, "Ce champ est rempli par l'autre partie");
  if (key === "tenantEmail") throw new HttpError(400, "L'email se modifie par la vérification par code (bouton « Changer d'email »)");
  const v = String(value ?? "").slice(0, 500);
  if (def.options && v && !def.options.includes(v)) throw new HttpError(400, "Valeur invalide");
  const lease = await getLease(user, leaseIdFrom(req));
  if (lease.lockedAt) throw new HttpError(409, "Le bail est signé et verrouillé");
  const column = user.role === "OWNER" ? "ownerFields" : "tenantFields";
  const current = user.role === "OWNER" ? lease.owner : lease.tenant;
  if ((current[key] ?? "") === v) return Response.json({ ok: true, unchanged: true });
  await db.lease.update({ where: { id: lease.id }, data: { [column]: { ...current, [key]: v } } });
  const removed = await invalidateSignatures("LEASE", lease.id);
  return Response.json({ ok: true, signaturesRemoved: removed });
});

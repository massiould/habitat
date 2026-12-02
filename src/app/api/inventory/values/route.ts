import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { getInventory, validateEntreeKey } from "@/lib/inventory/store";
import { invalidateSignatures } from "@/lib/signing";
import { leaseIdFrom } from "@/lib/lease-param";

export const PATCH = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const { changes } = (await req.json()) as { changes: Record<string, unknown> };
  if (!changes || typeof changes !== "object") throw new HttpError(400, "Corps invalide");
  const inv = await getInventory(user, leaseIdFrom(req));
  if (inv.entreeLockedAt) throw new HttpError(409, "L'état des lieux d'entrée est signé et verrouillé");
  const clean: Record<string, string> = {};
  for (const [k, raw] of Object.entries(changes)) {
    const v = String(raw ?? "").slice(0, 2000);
    const err = validateEntreeKey(inv.s, k, v);
    if (err) throw new HttpError(400, err);
    clean[k] = v;
  }
  const changed = Object.entries(clean).some(([k, v]) => (inv.v[k] ?? "") !== v);
  if (!changed) return Response.json({ ok: true, unchanged: true });
  // fusion atomique côté base pour éviter d'écraser des envois concurrents
  await db.$executeRaw`UPDATE "Inventory" SET "values" = "values" || ${JSON.stringify(clean)}::jsonb WHERE id = ${inv.id}`;
  await invalidateSignatures("INVENTORY", inv.id, "ENTREE");
  return Response.json({ ok: true });
});

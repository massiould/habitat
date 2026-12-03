import { readFile } from "node:fs/promises";
import { requireRole } from "@/lib/auth";
import { accountIdsOf, leaseIdsOf } from "@/lib/access";
import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { localPath, localStorageMode } from "@/lib/r2";

/** La personne peut-elle lire cette clé ? Nouvelles clés par compte, anciennes par bail / état des lieux / annexe (rattachée à un bien). */
async function canRead(user: { id: string; role: "OWNER" | "TENANT" }, key: string): Promise<boolean> {
  const leaseIds = await leaseIdsOf(user);
  let rest = key;
  const m = /^accounts\/([^/]+)\/(.*)$/.exec(key);
  if (m) {
    if (user.role === "OWNER") return (await accountIdsOf(user.id)).includes(m[1]);
    const leases = await db.lease.findMany({ where: { id: { in: leaseIds } }, select: { property: { select: { accountId: true } } } });
    if (!leases.some((l) => l.property.accountId === m[1])) return false;
    rest = m[2];
  }
  const [kind, id] = rest.split("/");
  if (kind === "leases" || kind === "receipts") return leaseIds.includes(id);
  if (kind === "inventories") return !!(await db.inventory.findFirst({ where: { id, leaseId: { in: leaseIds } }, select: { id: true } }));
  if (kind === "annexes") {
    const props = await db.lease.findMany({ where: { id: { in: leaseIds } }, select: { propertyId: true } });
    return !!(await db.annex.findFirst({ where: { r2Key: key, propertyId: { in: props.map((p) => p.propertyId) } }, select: { id: true } }));
  }
  if (kind === "issues") return !!(await db.issuePhoto.findFirst({ where: { r2Key: key, issue: { leaseId: { in: leaseIds } } }, select: { id: true } }));
  return false;
}

/** Développement sans R2 uniquement : sert les fichiers stockés sur le disque. */
export const GET = route(async (req: Request) => {
  if (!localStorageMode()) throw new HttpError(404, "Introuvable");
  const user = await requireRole("OWNER", "TENANT");
  const url = new URL(req.url);
  const key = url.searchParams.get("key") ?? "";
  const name = url.searchParams.get("name");
  if (!(await canRead(user, key))) throw new HttpError(404, "Fichier introuvable");
  let body: Buffer;
  try {
    body = await readFile(localPath(key));
  } catch {
    throw new HttpError(404, "Fichier introuvable");
  }
  const type = key.endsWith(".pdf") ? "application/pdf" : key.endsWith(".jpg") ? "image/jpeg" : key.endsWith(".png") ? "image/png" : key.endsWith(".webp") ? "image/webp" : "application/octet-stream";
  return new Response(new Uint8Array(body), {
    headers: { "content-type": type, ...(name ? { "content-disposition": `attachment; filename="${name.replace(/"/g, "")}"` } : {}) },
  });
});

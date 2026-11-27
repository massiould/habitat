import { db } from "../db";
import { realDeps, storePdf, type Deps } from "../deliver";
import { appendPdfs } from "../pdf/merge";
import { signaturesOf } from "../signing";
import { getLease } from "./store";
import { renderLeasePdf } from "./pdf";

export async function finalizeLease(leaseId: string, deps: Deps = realDeps): Promise<void> {
  // verrou atomique : un seul appel passe
  const claimed = await db.lease.updateMany({ where: { id: leaseId, pdfKey: null, lockedAt: null }, data: { lockedAt: new Date() } });
  if (claimed.count === 0) return;
  try {
    await produce(leaseId, deps);
  } catch (e) {
    await db.lease.update({ where: { id: leaseId }, data: { lockedAt: null } });
    throw e;
  }
}

async function produce(leaseId: string, deps: Deps) {
  const lease = await getLease();
  const signatures = await signaturesOf("LEASE", leaseId);
  const base = await renderLeasePdf({ conditions: lease.c, fields: lease.fields }, signatures);
  const annexes = await db.annex.findMany({ orderBy: { position: "asc" } });
  const annexBytes = await Promise.all(annexes.map((a) => deps.getObject(a.r2Key)));
  const bytes = annexBytes.length ? await appendPdfs(base, annexBytes.map((b) => new Uint8Array(b))) : base;
  const key = `leases/${leaseId}/bail-signe.pdf`;
  await storePdf(deps, key, bytes);
  await db.lease.update({ where: { id: leaseId }, data: { pdfKey: key } });
}

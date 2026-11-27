import { db } from "../db";
import { realDeps, storeAndMail, type DeliverOptions, type Deps } from "../deliver";
import { appendPdfs } from "../pdf/merge";
import { signaturesOf } from "../signing";
import { getLease } from "./store";
import { renderLeasePdf } from "./pdf";

export async function finalizeLease(leaseId: string, deps: Deps = realDeps, opts: DeliverOptions = {}): Promise<void> {
  // verrou atomique : un seul appel passe
  const claimed = await db.lease.updateMany({ where: { id: leaseId, pdfKey: null, lockedAt: null }, data: { lockedAt: new Date() } });
  if (claimed.count === 0) return;
  try {
    await produce(leaseId, deps, opts);
  } catch (e) {
    await db.lease.update({ where: { id: leaseId }, data: { lockedAt: null } });
    throw e;
  }
}

async function produce(leaseId: string, deps: Deps, opts: DeliverOptions) {
  const lease = await getLease();
  const signatures = await signaturesOf("LEASE", leaseId);
  const base = await renderLeasePdf({ conditions: lease.c, fields: lease.fields }, signatures);
  const annexes = await db.annex.findMany({ orderBy: { position: "asc" } });
  const annexBytes = await Promise.all(annexes.map((a) => deps.getObject(a.r2Key)));
  const bytes = annexBytes.length ? await appendPdfs(base, annexBytes.map((b) => new Uint8Array(b))) : base;
  const key = `leases/${leaseId}/bail-signe.pdf`;
  await storeAndMail(deps, opts, {
    key,
    bytes,
    filename: "Contrat de location.pdf",
    to: [lease.fields.tenantEmail ?? "", process.env.OWNER_EMAIL ?? ""],
    subject: "Votre contrat de location signé",
    intro: `Bonjour,\n\nLe contrat de location du logement situé ${lease.c.address} a été signé par les deux parties. Vous trouverez ci-joint le bail signé avec ses annexes (notice d'information, diagnostic de performance énergétique, état des risques).`,
  });
  await db.lease.update({ where: { id: leaseId }, data: { pdfKey: key } });
}

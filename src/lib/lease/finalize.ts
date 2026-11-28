import { PDFDocument } from "pdf-lib";
import { db } from "../db";
import { emailPdf, errorMessage, realDeps, storePdf, type Deps } from "../deliver";
import { appendPdfs, stampInitials } from "../pdf/merge";
import { partiesInitials } from "../auth";
import { signaturesOf } from "../signing";
import { getLease } from "./store";
import { renderLeasePdf } from "./pdf";

export type FinalizeResult = { emailError?: string };

export async function finalizeLease(leaseId: string, deps: Deps = realDeps): Promise<FinalizeResult | undefined> {
  // verrou atomique : un seul appel passe
  const claimed = await db.lease.updateMany({ where: { id: leaseId, pdfKey: null, lockedAt: null }, data: { lockedAt: new Date() } });
  if (claimed.count === 0) return undefined;
  let bytes: Uint8Array;
  try {
    bytes = await produce(leaseId, deps);
  } catch (e) {
    await db.lease.update({ where: { id: leaseId }, data: { lockedAt: null } });
    throw e;
  }
  // le PDF est stocké : un échec d'email n'annule rien, il pourra être renvoyé
  try {
    await sendLease(bytes, deps);
    return {};
  } catch (e) {
    console.error(e);
    return { emailError: errorMessage(e) };
  }
}

async function produce(leaseId: string, deps: Deps): Promise<Uint8Array> {
  const lease = await getLease();
  const signatures = await signaturesOf("LEASE", leaseId);
  const base = await renderLeasePdf({ conditions: lease.c, fields: lease.fields }, signatures);
  const annexes = await db.annex.findMany({ orderBy: { position: "asc" } });
  const annexBytes = await Promise.all(annexes.map((a) => deps.getObject(a.r2Key)));
  const merged = annexBytes.length ? await appendPdfs(base, annexBytes.map((b) => new Uint8Array(b))) : base;
  const ini = await partiesInitials();
  const basePages = (await PDFDocument.load(base)).getPageCount();
  const bytes = await stampInitials(merged, [ini.OWNER ?? "", ini.TENANT ?? ""], { makeRoomFromPage: basePages });
  const key = `leases/${leaseId}/bail-signe.pdf`;
  await storePdf(deps, key, bytes);
  await db.lease.update({ where: { id: leaseId }, data: { pdfKey: key } });
  return bytes;
}

async function sendLease(bytes: Uint8Array, deps: Deps) {
  const lease = await getLease();
  await emailPdf(deps, {
    to: [
      { email: lease.fields.ownerEmail ?? "", name: lease.c.ownerName },
      { email: lease.fields.tenantEmail ?? "", name: lease.c.tenantName },
    ],
    subject: "Votre contrat de location signé",
    lead: "Le contrat de location a été signé par les deux parties. Vous le trouverez en pièce jointe, avec ses annexes.",
    address: lease.c.address,
    paragraphs: ["Annexes jointes : notice d'information, diagnostic de performance énergétique et état des risques. Conservez ce document : il fait foi entre les parties."],
    filename: "Contrat de location.pdf",
    bytes,
  });
}

/** Renvoi manuel de l'email du bail signé (depuis le tableau de bord). */
export async function emailLease(leaseId: string, deps: Deps = realDeps): Promise<void> {
  const lease = await getLease();
  if (lease.id !== leaseId || !lease.pdfKey) throw new Error("Le bail n'est pas encore signé");
  await sendLease(new Uint8Array(await deps.getObject(lease.pdfKey)), deps);
}

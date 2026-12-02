import { PDFDocument } from "pdf-lib";
import { db } from "../db";
import { emailPdf, errorMessage, realDeps, storePdf, type Deps } from "../deliver";
import { appendPdfs, stampInitials } from "../pdf/merge";
import { partiesInitials, tenantContacts } from "../auth";
import { signaturesOf } from "../signing";
import { accountKey } from "../access";
import { pdfInput, type LeaseView } from "./store";
import { renderLeasePdf } from "./pdf";

export type FinalizeResult = { emailError?: string };

export async function finalizeLease(lease: LeaseView, deps: Deps = realDeps): Promise<FinalizeResult | undefined> {
  const leaseId = lease.id;
  // verrou atomique : un seul appel passe
  const claimed = await db.lease.updateMany({ where: { id: leaseId, pdfKey: null, lockedAt: null }, data: { lockedAt: new Date() } });
  if (claimed.count === 0) return undefined;
  let bytes: Uint8Array;
  try {
    bytes = await produce(lease, deps);
  } catch (e) {
    await db.lease.update({ where: { id: leaseId }, data: { lockedAt: null } });
    throw e;
  }
  // le PDF est stocké : un échec d'email n'annule rien, il pourra être renvoyé
  try {
    await sendLease(lease, bytes, deps);
    return {};
  } catch (e) {
    console.error(e);
    return { emailError: errorMessage(e) };
  }
}

async function produce(lease: LeaseView, deps: Deps): Promise<Uint8Array> {
  const leaseId = lease.id;
  const signatures = await signaturesOf("LEASE", leaseId);
  const base = await renderLeasePdf(pdfInput(lease), signatures);
  const annexes = await db.annex.findMany({ where: { propertyId: lease.propertyId }, orderBy: { position: "asc" } });
  const annexBytes = await Promise.all(annexes.map((a) => deps.getObject(a.r2Key)));
  const merged = annexBytes.length ? await appendPdfs(base, annexBytes.map((b) => new Uint8Array(b))) : base;
  const ini = await partiesInitials(lease);
  const basePages = (await PDFDocument.load(base)).getPageCount();
  const bytes = await stampInitials(merged, [ini.OWNER ?? "", ...ini.TENANTS.map((x) => x ?? "")], { makeRoomFromPage: basePages });
  const key = accountKey(lease.accountId, `leases/${leaseId}/bail-signe.pdf`);
  await storePdf(deps, key, bytes);
  await db.lease.update({ where: { id: leaseId }, data: { pdfKey: key } });
  return bytes;
}

/** Chaque locataire du bail (bail à un seul locataire : salué par le nom du bail, comme avant). */
async function tenantRecipients(lease: LeaseView) {
  const contacts = await tenantContacts(lease);
  return contacts.map((t) => ({ email: t.email, name: contacts.length === 1 ? lease.c.tenantName : t.name }));
}

async function sendLease(lease: LeaseView, bytes: Uint8Array, deps: Deps) {
  await emailPdf(deps, {
    to: [{ email: lease.owner.ownerEmail ?? "", name: lease.c.ownerName }, ...(await tenantRecipients(lease))],
    subject: "Votre contrat de location signé",
    lead: `Le contrat de location a été signé par ${lease.tenants.length > 1 ? "toutes les parties" : "les deux parties"}. Vous le trouverez en pièce jointe, avec ses annexes.`,
    address: lease.c.address,
    paragraphs: ["Annexes jointes : notice d'information, diagnostic de performance énergétique et état des risques. Conservez ce document : il fait foi entre les parties."],
    filename: "Contrat de location.pdf",
    leaseId: lease.id,
    bytes,
  });
}

/** Renvoi manuel de l'email du bail signé (depuis le tableau de bord). */
export async function emailLease(lease: LeaseView, deps: Deps = realDeps): Promise<void> {
  if (!lease.pdfKey) throw new Error("Le bail n'est pas encore signé");
  await sendLease(lease, new Uint8Array(await deps.getObject(lease.pdfKey)), deps);
}

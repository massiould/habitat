import { Prisma, type RentReceipt } from "@prisma/client";
import { db } from "../db";
import { accountKey } from "../access";
import { tenantContacts } from "../auth";
import { HttpError } from "../http";
import { errorMessage, realDeps, type Deps } from "../deliver";
import { renderEmail } from "../email-template";
import type { LeaseView } from "../lease/store";
import { daysInMonth, euros, isPeriod, maskIban, periodLabel, prorata, receiptLabel, span, toCents } from "./amounts";
import { renderReceiptPdf } from "./pdf";

export type IssueInput = {
  period: unknown;
  paidOn: unknown;
  /** période partielle : 1er et dernier jour couverts dans le mois (sinon mois complet) */
  firstDay?: unknown;
  lastDay?: unknown;
  /** montants payés ; par défaut ceux du bail, au prorata si la période est partielle */
  rent?: unknown;
  charges?: unknown;
};

const receiptNumber = (period: string) => `Q-${period}`;
export const receiptFilename = (period: string) => `Quittance de loyer ${period}.pdf`;

/** Emails des locataires (vérifié sur le compte, sinon saisi dans le bail), sans doublon ni vide. */
async function tenantEmails(lease: LeaseView): Promise<string[]> {
  return [...new Set((await tenantContacts(lease)).map((t) => t.email).filter(Boolean))];
}

const joined = (values: (string | undefined)[]) => values.map((x) => x?.trim()).filter(Boolean).join(", ") || undefined;

function parseDay(v: unknown): Date | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

const blank = (v: unknown) => v === undefined || v === null || v === "";

/** Jours couverts : null/null = mois complet. */
function parseSpan(period: string, first: unknown, last: unknown): { firstDay: number | null; lastDay: number | null } {
  if (blank(first) && blank(last)) return { firstDay: null, lastDay: null };
  const n = daysInMonth(period);
  const f = Number(first ?? 1);
  const l = Number(last ?? n);
  if (!Number.isInteger(f) || !Number.isInteger(l) || f < 1 || l > n || f > l)
    throw new HttpError(422, `Période invalide : choisissez des jours entre le 1 et le ${n}, le début avant la fin`);
  return f === 1 && l === n ? { firstDay: null, lastDay: null } : { firstDay: f, lastDay: l };
}

/**
 * Le bailleur a reçu le virement : crée la quittance du mois, son PDF, et l'envoie au locataire.
 * Un échec d'email n'annule pas la quittance (renvoi possible depuis le tableau de bord).
 */
export async function issueReceipt(lease: LeaseView, input: IssueInput, deps: Deps = realDeps): Promise<{ receipt: RentReceipt; emailError?: string }> {
  if (!lease.lockedAt) throw new HttpError(409, "Le bail doit être signé avant d'émettre des quittances");
  if (!isPeriod(input.period)) throw new HttpError(422, "Mois invalide");
  const paidOn = parseDay(input.paidOn);
  if (!paidOn) throw new HttpError(422, "Date de réception du virement invalide");
  if (paidOn.getTime() > Date.now() + 24 * 3600 * 1000) throw new HttpError(422, "La date de réception ne peut pas être dans le futur");
  const { firstDay, lastDay } = parseSpan(input.period, input.firstDay, input.lastDay);
  const sp = span(input.period, { firstDay, lastDay });
  const byDefault = (monthly: string) => {
    const c = toCents(monthly);
    return c === null ? null : prorata(c, sp.days, sp.total);
  };
  const rentCents = blank(input.rent) ? byDefault(lease.c.rent) : toCents(input.rent);
  const chargesCents = blank(input.charges) ? byDefault(lease.c.charges) : toCents(input.charges);
  if (rentCents === null || chargesCents === null) throw new HttpError(422, "Montant invalide");
  if (rentCents + chargesCents === 0) throw new HttpError(422, "Le montant total ne peut pas être nul");

  let receipt: RentReceipt;
  try {
    receipt = await db.rentReceipt.create({ data: { leaseId: lease.id, period: input.period, firstDay, lastDay, rentCents, chargesCents, paidOn } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
      throw new HttpError(409, `La quittance de ${periodLabel(input.period)} a déjà été émise`);
    throw e;
  }

  let bytes: Uint8Array;
  try {
    bytes = await produce(receipt, lease, deps);
    receipt = await db.rentReceipt.update({ where: { id: receipt.id }, data: { pdfKey: newPdfKey(lease, receipt) } });
  } catch (e) {
    // rien n'a été envoyé : on efface pour pouvoir réessayer
    await db.rentReceipt.delete({ where: { id: receipt.id } }).catch(() => {});
    throw e;
  }

  try {
    receipt = await sendReceipt(receipt, lease, bytes, deps);
    return { receipt };
  } catch (e) {
    console.error(e);
    return { receipt, emailError: errorMessage(e) };
  }
}

const newPdfKey = (lease: LeaseView, r: RentReceipt) => accountKey(lease.accountId, `receipts/${r.leaseId}/quittance-${r.period}.pdf`);

async function produce(r: RentReceipt, lease: LeaseView, deps: Deps): Promise<Uint8Array> {
  const ownerSig = await db.signature.findFirst({
    where: { docType: "LEASE", docId: lease.id, role: "OWNER" },
    orderBy: { signedAt: "desc" },
    select: { imagePng: true },
  });
  const street = lease.owner.ownerStreet?.trim();
  const bytes = await renderReceiptPdf({
    number: receiptNumber(r.period),
    period: r.period,
    firstDay: r.firstDay,
    lastDay: r.lastDay,
    rentCents: r.rentCents,
    chargesCents: r.chargesCents,
    paidOn: r.paidOn,
    issuedAt: r.issuedAt,
    ownerName: lease.c.ownerName,
    ownerAddress: [street, lease.c.ownerCity].filter(Boolean).join(", "),
    ownerEmail: lease.owner.ownerEmail,
    ownerPhone: lease.owner.ownerPhone,
    // colocation : « A et B », et les coordonnées de chacun
    tenantName: lease.c.tenantName,
    tenantEmail: joined(await tenantEmails(lease)),
    tenantPhone: joined(lease.tenants.map((t) => t.fields.tenantPhone)),
    address: lease.c.address,
    dwellingSummary: lease.c.dwellingSummary,
    ibanMasked: maskIban(lease.owner.iban),
    appUrl: process.env.APP_URL?.replace(/\/$/, "") || undefined,
    signPlace: lease.owner.signPlace?.trim() || lease.c.ownerCity,
    ownerSignaturePng: ownerSig?.imagePng,
  });
  await deps.putObject(newPdfKey(lease, r), bytes, "application/pdf");
  return bytes;
}

async function sendReceipt(r: RentReceipt, lease: LeaseView, bytes: Uint8Array, deps: Deps): Promise<RentReceipt> {
  const to = await tenantEmails(lease);
  if (!to.length) throw new Error("Aucun email connu pour le locataire");
  const label = receiptLabel(r.period, r);
  const appUrl = (process.env.APP_URL ?? "").replace(/\/$/, "");
  const { html, text } = renderEmail({
    greetingName: lease.c.tenantName,
    title: `Quittance de loyer — ${label}`,
    lead: `Votre bailleur a bien reçu votre paiement de ${euros(r.rentCents + r.chargesCents)} pour ${label}. Votre quittance de loyer est jointe à ce message.`,
    address: lease.c.address,
    buttonLabel: appUrl ? "Voir mes quittances" : undefined,
    buttonUrl: appUrl ? `${appUrl}/quittances?bail=${lease.id}` : undefined,
    paragraphs: [
      "Elle reste téléchargeable à tout moment depuis votre espace. Conservez-la : elle peut vous être demandée (CAF, dossier de location, impôts…).",
    ],
  });
  await deps.sendMail({
    to,
    subject: `Quittance de loyer — ${label}`,
    text,
    html,
    attachment: { filename: receiptFilename(r.period), bytes },
  });
  return db.rentReceipt.update({ where: { id: r.id }, data: { emailedTo: to.join(", "), emailedAt: new Date() } });
}

/** Renvoi manuel d'une quittance déjà émise. */
export async function resendReceipt(lease: LeaseView, id: string, deps: Deps = realDeps): Promise<RentReceipt> {
  const r = await db.rentReceipt.findUnique({ where: { id } });
  if (!r?.pdfKey || r.leaseId !== lease.id) throw new HttpError(404, "Quittance introuvable");
  const bytes = new Uint8Array(await deps.getObject(r.pdfKey));
  try {
    return await sendReceipt(r, lease, bytes, deps);
  } catch (e) {
    throw new HttpError(502, `Envoi impossible : ${errorMessage(e)}`);
  }
}

import { getObject, putObject } from "./r2";
import { sendMail, type MailInput } from "./mail";
import { renderEmail } from "./email-template";

export type Deps = {
  putObject: (k: string, b: Uint8Array | Buffer, t: string) => Promise<void>;
  getObject: (k: string) => Promise<Buffer>;
  sendMail: (m: MailInput) => Promise<void>;
};
export const realDeps: Deps = { putObject, getObject, sendMail };

/** Stocke le PDF signé ; il est ensuite téléchargeable depuis le site par les deux parties. */
export async function storePdf(deps: Deps, key: string, bytes: Uint8Array) {
  await deps.putObject(key, bytes, "application/pdf");
}

const MAX_ATTACHMENT = 14 * 1024 * 1024; // Mailjet : 15 Mo par message

export type Recipient = { email: string; name: string };

/** Envoie le PDF par email, un message personnalisé par destinataire (pièce jointe, ou renvoi vers le site s'il est trop lourd). */
export async function emailPdf(
  deps: Deps,
  p: { to: Recipient[]; subject: string; lead: string; address: string; paragraphs: string[]; filename: string; bytes: Uint8Array; leaseId?: string },
) {
  const seen = new Set<string>();
  const recipients = p.to.filter((r) => {
    const e = r.email.trim().toLowerCase();
    if (!e || seen.has(e)) return false;
    seen.add(e);
    return true;
  });
  if (!recipients.length) throw new Error("Aucun destinataire : renseignez les emails du bailleur et du locataire");
  const attach = p.bytes.byteLength <= MAX_ATTACHMENT;
  const appUrl = process.env.APP_URL?.replace(/\/$/, "");
  const errors: string[] = [];
  for (const r of recipients) {
    const { html, text } = renderEmail({
      greetingName: r.name,
      title: p.subject,
      lead: p.lead,
      address: p.address,
      buttonLabel: appUrl ? "Accéder à mon espace" : undefined,
      buttonUrl: appUrl ? `${appUrl}/login${p.leaseId ? `?bail=${encodeURIComponent(p.leaseId)}` : ""}` : undefined,
      paragraphs: [
        attach
          ? "Le document signé est joint à ce message au format PDF. Il reste aussi téléchargeable à tout moment depuis votre espace."
          : "Le document est trop volumineux pour être joint : téléchargez-le depuis votre espace.",
        ...p.paragraphs,
      ],
    });
    try {
      await deps.sendMail({ to: [r.email.trim()], subject: p.subject, text, html, attachment: attach ? { filename: p.filename, bytes: p.bytes } : undefined });
    } catch (e) {
      errors.push(`${r.email} : ${errorMessage(e)}`);
    }
  }
  if (errors.length) throw new Error(errors.join(" ; "));
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

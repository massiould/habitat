import type { MailInput } from "./mail";
import { sendMail } from "./mail";
import { getObject, presignGet, putObject } from "./r2";

export type Deps = {
  sendMail: (m: MailInput) => Promise<void>;
  putObject: (k: string, b: Uint8Array | Buffer, t: string) => Promise<void>;
  getObject: (k: string) => Promise<Buffer>;
  presignGet: (k: string, seconds?: number, name?: string) => Promise<string>;
};
export const realDeps: Deps = { sendMail, putObject, getObject, presignGet };

export type DeliverOptions = { maxAttachmentBytes?: number };
const MAX = 20 * 1024 * 1024;
const SEVEN_DAYS = 7 * 24 * 3600;

/** Stocke le PDF et l'envoie par email (pièce jointe, ou lien si trop lourd). */
export async function storeAndMail(
  deps: Deps,
  opts: DeliverOptions,
  p: { key: string; bytes: Uint8Array; filename: string; to: string[]; subject: string; intro: string },
) {
  await deps.putObject(p.key, p.bytes, "application/pdf");
  const to = [...new Set(p.to.map((t) => t.trim()).filter(Boolean))];
  if (!to.length) return;
  const max = opts.maxAttachmentBytes ?? MAX;
  const signature = "\n\nCe message a été envoyé automatiquement par le site de gestion de la location.";
  if (p.bytes.byteLength <= max) {
    await deps.sendMail({ to, subject: p.subject, text: `${p.intro}\n\nLe document est joint à ce message (PDF).${signature}`, attachments: [{ filename: p.filename, content: p.bytes }] });
  } else {
    const url = await deps.presignGet(p.key, SEVEN_DAYS, p.filename);
    await deps.sendMail({
      to,
      subject: p.subject,
      text: `${p.intro}\n\nLe document est trop volumineux pour être joint. Téléchargez-le ici (lien valable 7 jours) :\n${url}\n\nIl reste aussi disponible sur le site, rubrique de votre espace.${signature}`,
    });
  }
}

import { getObject, putObject } from "./r2";
import { sendMail, type MailInput } from "./mail";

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

/** Envoie le PDF par email (pièce jointe, ou renvoi vers le site s'il est trop lourd). */
export async function emailPdf(
  deps: Deps,
  p: { to: string[]; subject: string; intro: string; filename: string; bytes: Uint8Array },
) {
  const footer = "\n\nLe document reste téléchargeable à tout moment depuis votre espace sur le site de la location.\n\nCe message a été envoyé automatiquement.";
  if (p.bytes.byteLength <= MAX_ATTACHMENT)
    await deps.sendMail({ to: p.to, subject: p.subject, text: `${p.intro}\n\nLe document signé est joint à ce message (PDF).${footer}`, attachment: { filename: p.filename, bytes: p.bytes } });
  else await deps.sendMail({ to: p.to, subject: p.subject, text: `${p.intro}\n\nLe document est trop volumineux pour être joint : connectez-vous au site pour le télécharger.${footer}` });
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

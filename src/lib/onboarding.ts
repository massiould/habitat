import { createHash, randomInt } from "node:crypto";
import type { User } from "@prisma/client";
import { db } from "./db";
import { HttpError } from "./http";
import { EMAIL_RE, hashPassword } from "./auth";
import { sendMail } from "./mail";
import { renderEmail } from "./email-template";
import { getLease, isLegacyLease } from "./lease/store";
import { leaseIdsOf } from "./access";
import { invalidateSignatures } from "./signing";

const CODE_TTL_MS = 15 * 60 * 1000;
const RESEND_MS = 30 * 1000;
const MAX_ATTEMPTS = 5;

const hashCode = (userId: string, code: string) => createHash("sha256").update(`${userId}:${code}`).digest("hex");

export async function sendEmailCode(user: User, rawEmail: unknown): Promise<void> {
  const email = String(rawEmail ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 200) throw new HttpError(400, "Adresse email invalide");
  if (user.emailCodeSentAt && Date.now() - user.emailCodeSentAt.getTime() < RESEND_MS)
    throw new HttpError(429, "Un code vient d'être envoyé : patientez 30 secondes avant d'en demander un autre");
  const taken = await db.user.findFirst({ where: { email, emailVerifiedAt: { not: null }, NOT: { id: user.id } } });
  if (taken) throw new HttpError(409, "Cette adresse est déjà utilisée");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.user.update({
    where: { id: user.id },
    data: { emailCodeHash: hashCode(user.id, code), emailCodeFor: email, emailCodeExpires: new Date(Date.now() + CODE_TTL_MS), emailCodeAttempts: 0, emailCodeSentAt: new Date() },
  });
  const { html, text } = renderEmail({
    title: "Votre code de vérification",
    lead: "Voici votre code pour confirmer votre adresse email sur l'espace de la location :",
    code,
    paragraphs: ["Ce code est valable 15 minutes. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message."],
  });
  try {
    await sendMail({ to: [email], subject: `${code} est votre code de vérification`, text, html });
  } catch (e) {
    console.error(e);
    throw new HttpError(502, "L'email n'a pas pu être envoyé. Vérifiez l'adresse et réessayez.");
  }
}

export async function verifyEmailCode(user: User, rawCode: unknown): Promise<string> {
  const code = String(rawCode ?? "").replace(/\s/g, "");
  const expired = !user.emailCodeHash || !user.emailCodeFor || !user.emailCodeExpires || user.emailCodeExpires.getTime() < Date.now();
  if (expired || user.emailCodeAttempts >= MAX_ATTEMPTS) throw new HttpError(400, "Code expiré : demandez-en un nouveau");
  if (hashCode(user.id, code) !== user.emailCodeHash) {
    await db.user.update({ where: { id: user.id }, data: { emailCodeAttempts: { increment: 1 } } });
    throw new HttpError(400, "Code incorrect");
  }
  const email = user.emailCodeFor!;
  await db.user.update({
    where: { id: user.id },
    data: { email, emailVerifiedAt: new Date(), emailCodeHash: null, emailCodeFor: null, emailCodeExpires: null, emailCodeAttempts: 0 },
  });
  // l'email vérifié devient l'email du locataire dans chaque bail non signé
  if (user.role === "TENANT") {
    for (const id of await leaseIdsOf(user)) {
      const lease = await getLease(user, id);
      if (lease.lockedAt) continue;
      if (isLegacyLease(lease)) {
        // bail repris : ses champs locataire restent dans Lease.tenantFields
        if ((lease.tenant.tenantEmail ?? "").trim().toLowerCase() === email) continue;
        await db.lease.update({ where: { id: lease.id }, data: { tenantFields: { ...lease.tenant, tenantEmail: email } } });
      } else {
        const mine = lease.tenants.find((t) => t.userId === user.id);
        if (!mine || (mine.fields.tenantEmail ?? "").trim().toLowerCase() === email) continue;
        await db.leaseTenant.update({ where: { leaseId_userId: { leaseId: lease.id, userId: user.id } }, data: { fields: { ...mine.fields, tenantEmail: email } } });
      }
      await invalidateSignatures("LEASE", lease.id);
    }
  }
  return email;
}

export async function setOwnPassword(user: User, rawPassword: unknown): Promise<void> {
  if (!user.emailVerifiedAt) throw new HttpError(409, "Vérifiez d'abord votre adresse email");
  const password = String(rawPassword ?? "");
  if (password.length < 8 || password.length > 200) throw new HttpError(400, "Le mot de passe doit contenir au moins 8 caractères");
  await db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password), mustChangePassword: false } });
}

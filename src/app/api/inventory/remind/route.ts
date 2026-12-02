import { leaseTenants, requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { getInventory } from "@/lib/inventory/store";
import { getLease } from "@/lib/lease/store";
import { sendMail } from "@/lib/mail";
import { renderEmail } from "@/lib/email-template";
import { leaseIdFrom } from "@/lib/lease-param";

/** Le bailleur envoie au locataire un rappel simple : relire, signer et parapher l'état des lieux. */
export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const inv = await getInventory(user, leaseIdFrom(req));
  if (inv.entreeLockedAt) throw new HttpError(409, "L'état des lieux est déjà signé et verrouillé");
  const signed = await db.signature.findFirst({ where: { docType: "INVENTORY", docId: inv.id, phase: "ENTREE", role: "TENANT" } });
  if (signed) throw new HttpError(409, "Le locataire a déjà signé l'état des lieux");
  const tenant = (await leaseTenants(inv.leaseId))[0];
  if (!tenant) throw new HttpError(409, "Aucun accès locataire");
  const lease = await getLease(user, inv.leaseId);
  const to = (tenant.email ?? lease.tenant.tenantEmail ?? "").trim().toLowerCase();
  if (!to) throw new HttpError(409, "Aucun email connu pour le locataire");

  const appUrl = (process.env.APP_URL ?? "").replace(/\/$/, "");
  const firstLogin = tenant.mustChangePassword || !tenant.emailVerifiedAt;
  const loginId = tenant.emailVerifiedAt && tenant.email ? tenant.email : tenant.username;
  const steps = [
    firstLogin
      ? `Appuyez sur le bouton ci-dessous et connectez-vous avec l'identifiant ${loginId} et le mot de passe que votre bailleur vous a donné. Le site vous demande ensuite votre email, un code reçu par email, puis de choisir votre propre mot de passe.`
      : `Appuyez sur le bouton ci-dessous et connectez-vous (identifiant : ${loginId}, avec votre mot de passe).`,
    "Relisez l'état des lieux : chaque pièce, ses photos et le mobilier.",
    "Tout en bas de la page : recopiez « Certifié exact », signez avec le doigt dans le grand cadre, puis dessinez vos initiales dans le petit cadre (ce sont vos paraphes).",
    "Appuyez sur « Signer l'état des lieux ». C'est terminé : vous recevrez le document signé par email.",
  ];
  const { html, text } = renderEmail({
    greetingName: lease.c.tenantName,
    title: "État des lieux à signer",
    lead: "Il ne reste qu'une étape : relire et signer l'état des lieux d'entrée de votre logement. Cela prend 2 minutes, depuis votre téléphone.",
    address: inv.c.edlAddress,
    steps,
    buttonLabel: appUrl ? "Relire et signer l'état des lieux" : undefined,
    buttonUrl: appUrl ? `${appUrl}/etat-des-lieux` : undefined,
    paragraphs: ["Pour toute question, contactez directement votre bailleur."],
  });
  try {
    await sendMail({ to: [to], subject: "Votre état des lieux est prêt à signer", text, html });
  } catch (e) {
    console.error(e);
    throw new HttpError(502, "L'email n'a pas pu être envoyé. Réessayez dans quelques instants.");
  }
  return Response.json({ ok: true, to });
});

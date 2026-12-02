import { requireRole, tenantContacts } from "@/lib/auth";
import { db } from "@/lib/db";
import { HttpError, route } from "@/lib/http";
import { getInventory } from "@/lib/inventory/store";
import { signaturesOf, tenantSignature } from "@/lib/signing";
import { sendMail } from "@/lib/mail";
import { renderEmail } from "@/lib/email-template";
import { leaseIdFrom } from "@/lib/lease-param";

/** Le bailleur envoie à chaque locataire qui n'a pas encore signé un rappel simple : relire, signer et parapher l'état des lieux. */
export const POST = route(async (req: Request) => {
  const user = await requireRole("OWNER");
  const inv = await getInventory(user, leaseIdFrom(req));
  if (inv.entreeLockedAt) throw new HttpError(409, "L'état des lieux est déjà signé et verrouillé");
  const sigs = await signaturesOf("INVENTORY", inv.id, "ENTREE");
  const single = inv.tenants.length === 1;
  const waiting = inv.tenants.filter((t) => !tenantSignature(sigs, t.userId, single));
  if (inv.tenants.length > 0 && waiting.length === 0)
    throw new HttpError(409, single ? "Le locataire a déjà signé l'état des lieux" : "Les locataires ont déjà signé l'état des lieux");
  const ids = waiting.map((t) => t.userId).filter((id): id is string => !!id);
  const accounts = await db.user.findMany({ where: { id: { in: ids }, active: true } });
  if (accounts.length === 0) throw new HttpError(409, "Aucun accès locataire");
  const contacts = await tenantContacts({ tenants: waiting });
  const appUrl = (process.env.APP_URL ?? "").replace(/\/$/, "");
  const sent: string[] = [];
  for (const tenant of accounts) {
    const contact = contacts.find((c) => c.userId === tenant.id);
    const to = contact?.email ?? "";
    // un locataire sans email connu est ignoré
    if (!to) continue;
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
      greetingName: single ? inv.c.tenantName : (contact?.name ?? inv.c.tenantName),
      title: "État des lieux à signer",
      lead: "Il ne reste qu'une étape : relire et signer l'état des lieux d'entrée de votre logement. Cela prend 2 minutes, depuis votre téléphone.",
      address: inv.c.edlAddress,
      steps,
      buttonLabel: appUrl ? "Relire et signer l'état des lieux" : undefined,
      buttonUrl: appUrl ? `${appUrl}/etat-des-lieux?bail=${inv.leaseId}` : undefined,
      paragraphs: ["Pour toute question, contactez directement votre bailleur."],
    });
    try {
      await sendMail({ to: [to], subject: "Votre état des lieux est prêt à signer", text, html });
      sent.push(to);
    } catch (e) {
      console.error(e);
      throw new HttpError(502, "L'email n'a pas pu être envoyé. Réessayez dans quelques instants.");
    }
  }
  if (sent.length === 0) throw new HttpError(409, "Aucun email connu pour le locataire");
  return Response.json({ ok: true, to: sent.join(", ") });
});

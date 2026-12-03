import { renderEmail } from "./email-template";

export type IssueMailInput = {
  issueId: string;
  leaseId: string;
  title: string;
  /** libellé et adresse du bien */
  propertyLabel: string;
  address: string;
  /** auteur du signalement ou du message */
  authorName?: string;
  /** début du message (newMessageMail) */
  body?: string;
  greetingName?: string;
};

const issueUrl = (i: IssueMailInput) => {
  const base = (process.env.APP_URL ?? "").replace(/\/$/, "");
  return base ? `${base}/signalements/${i.issueId}?bail=${i.leaseId}` : undefined;
};

const where = (i: IssueMailInput) => [i.propertyLabel, i.address].filter(Boolean).join(" — ");

export function newIssueMail(i: IssueMailInput): { subject: string; text: string; html: string } {
  const url = issueUrl(i);
  const { html, text } = renderEmail({
    greetingName: i.greetingName,
    title: `Nouveau signalement : ${i.title}`,
    lead: `${i.authorName ? `${i.authorName} signale` : "Un locataire signale"} un problème dans le logement : ${where(i)}.`,
    address: i.address,
    buttonLabel: url ? "Voir le signalement" : undefined,
    buttonUrl: url,
    paragraphs: [`Objet : ${i.title}`, "Vous pouvez répondre et suivre l'avancement directement depuis votre espace."],
  });
  return { subject: `Nouveau signalement : ${i.title}`, text, html };
}

export function newMessageMail(i: IssueMailInput): { subject: string; text: string; html: string } {
  const url = issueUrl(i);
  const excerpt = (i.body ?? "").trim();
  const { html, text } = renderEmail({
    greetingName: i.greetingName,
    title: `Nouveau message : ${i.title}`,
    lead: `${i.authorName ? `${i.authorName} a répondu` : "Un nouveau message a été publié"} sur le signalement « ${i.title} » (${where(i)}).`,
    address: i.address,
    buttonLabel: url ? "Lire le message" : undefined,
    buttonUrl: url,
    paragraphs: excerpt ? [excerpt.length > 200 ? `${excerpt.slice(0, 199)}…` : excerpt] : ["Le message contient une photo."],
  });
  return { subject: `Nouveau message : ${i.title}`, text, html };
}

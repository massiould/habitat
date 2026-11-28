export type MailInput = {
  to: string[];
  subject: string;
  text: string;
  html?: string;
  attachment?: { filename: string; bytes: Uint8Array };
};

/** Envoi via l'API Mailjet v3.1. Lève une erreur si Mailjet refuse. */
export async function sendMail(m: MailInput): Promise<void> {
  // tests locaux de bout en bout : n'envoie rien, écrit le message dans le journal
  if (process.env.MAIL_LOG_ONLY === "1") {
    console.log(`[MAIL_LOG_ONLY] à ${m.to.join(", ")} — ${m.subject}\n${m.text}`);
    return;
  }
  const key = process.env.MAILJET_API_KEY;
  const secret = process.env.MAILJET_SECRET_KEY;
  const from = process.env.MAILJET_FROM;
  if (!key || !secret || !from) throw new Error("Mailjet non configuré (MAILJET_API_KEY / MAILJET_SECRET_KEY / MAILJET_FROM)");
  const to = [...new Set(m.to.map((t) => t.trim()).filter(Boolean))];
  if (!to.length) throw new Error("Aucun destinataire");
  const message: Record<string, unknown> = {
    From: { Email: from, Name: "Habitat - Location" },
    To: to.map((Email) => ({ Email })),
    Subject: m.subject,
    TextPart: m.text,
  };
  if (m.html) message.HTMLPart = m.html;
  if (m.attachment)
    message.Attachments = [{ ContentType: "application/pdf", Filename: m.attachment.filename, Base64Content: Buffer.from(m.attachment.bytes).toString("base64") }];
  const r = await fetch("https://api.mailjet.com/v3.1/send", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Basic " + Buffer.from(`${key}:${secret}`).toString("base64") },
    body: JSON.stringify({ Messages: [message] }),
  });
  const body = await r.text();
  if (!r.ok) throw new Error(`Mailjet ${r.status} : ${body.slice(0, 300)}`);
  const status = (JSON.parse(body) as { Messages?: { Status?: string }[] }).Messages?.[0]?.Status;
  if (status !== "success") throw new Error(`Mailjet : envoi refusé (${body.slice(0, 300)})`);
}

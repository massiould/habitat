import nodemailer, { type Transporter } from "nodemailer";

export type MailInput = {
  to: string[];
  subject: string;
  text: string;
  attachments?: { filename: string; content: Uint8Array }[];
};

let transport: Transporter | null = null;

export async function sendMail(m: MailInput): Promise<void> {
  if (!transport)
    transport = nodemailer.createTransport({
      service: "gmail",
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
    });
  await transport.sendMail({
    from: { name: "Habitat — Location", address: process.env.GMAIL_USER! },
    to: m.to,
    subject: m.subject,
    text: m.text,
    attachments: m.attachments?.map((a) => ({ filename: a.filename, content: Buffer.from(a.content) })),
  });
}

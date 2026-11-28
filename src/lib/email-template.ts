// Gabarit HTML des emails (tables + styles en ligne, compatibles Gmail / Outlook / mobile).

export type EmailContent = {
  greetingName?: string;
  title: string;
  lead: string;
  address?: string;
  /** code mis en évidence (ex. code de vérification) */
  code?: string;
  /** étapes numérotées, affichées avant le bouton */
  steps?: string[];
  buttonLabel?: string;
  buttonUrl?: string;
  paragraphs: string[];
};

const NAVY = "#1b2a4e";
const TEAL = "#17a398";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const FONT = "font-family:Roboto,'Segoe UI',Helvetica,Arial,sans-serif;";

function logo(size: number) {
  return `<span style="${FONT}font-size:${size}px;font-weight:700;color:${NAVY};letter-spacing:-0.5px;">&#8962;&nbsp;Habitat</span>`;
}

export function renderEmail(c: EmailContent): { html: string; text: string } {
  const p = (t: string) => `<p style="margin:0 0 16px;${FONT}font-size:15px;line-height:24px;color:#2f3a45;">${esc(t)}</p>`;
  const hello = c.greetingName ? `Bonjour ${c.greetingName},` : "Bonjour,";
  const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(c.title)}</title></head>
<body style="margin:0;padding:0;background:#f1f3f1;">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(c.lead)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f3f1;">
  <tr><td align="center" style="padding:32px 12px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e3e6e3;border-radius:8px;">
      <tr><td style="padding:32px 30px 8px;">${logo(28)}</td></tr>
      <tr><td style="padding:16px 30px 14px;">
        ${p(hello)}
        ${p(c.lead)}
        ${
          c.address
            ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 22px;"><tr><td style="background:#f1f3f1;border-radius:6px;padding:18px 20px;${FONT}font-size:15px;color:${NAVY};font-weight:500;">${esc(c.address)}</td></tr></table>`
            : ""
        }
        ${
          c.code
            ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 22px;"><tr><td align="center" style="background:#f1f3f1;border-radius:6px;padding:20px;font-family:'Roboto Mono',Consolas,monospace;font-size:34px;font-weight:700;letter-spacing:10px;color:${NAVY};">${esc(c.code)}</td></tr></table>`
            : ""
        }
        ${
          c.steps?.length
            ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;">${c.steps
                .map(
                  (st, i) =>
                    `<tr><td valign="top" style="padding:0 12px 12px 0;width:28px;"><div style="width:26px;height:26px;border-radius:13px;background:${NAVY};color:#fff;${FONT}font-size:14px;font-weight:700;line-height:26px;text-align:center;">${i + 1}</div></td><td valign="top" style="padding:3px 0 12px;${FONT}font-size:15px;line-height:22px;color:#2f3a45;">${esc(st)}</td></tr>`,
                )
                .join("")}</table>`
            : ""
        }
        ${
          c.buttonUrl && c.buttonLabel
            ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px;"><tr><td style="background:${TEAL};border-radius:5px;"><a href="${esc(c.buttonUrl)}" style="display:inline-block;padding:14px 24px;${FONT}font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;">${esc(c.buttonLabel)}</a></td></tr></table>`
            : ""
        }
        ${c.paragraphs.map(p).join("\n        ")}
      </td></tr>
    </table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
      <tr><td style="padding:22px 30px;${FONT}font-size:12px;line-height:18px;color:#7a8590;">
        ${logo(16)}<br>Location meublée · message envoyé automatiquement, merci de ne pas y répondre.
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`;

  const text = [
    hello,
    "",
    c.lead,
    ...(c.address ? ["", c.address] : []),
    ...(c.code ? ["", `Code : ${c.code}`] : []),
    ...(c.steps?.length ? ["", ...c.steps.map((st, i) => `${i + 1}. ${st}`)] : []),
    ...(c.buttonUrl ? ["", `${c.buttonLabel ?? "Accéder"} : ${c.buttonUrl}`] : []),
    ...c.paragraphs.flatMap((x) => ["", x]),
    "",
    "Habitat — Location meublée. Message envoyé automatiquement.",
  ].join("\n");
  return { html, text };
}

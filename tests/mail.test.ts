import { afterEach, expect, test, vi } from "vitest";
import { sendMail } from "@/lib/mail";

afterEach(() => vi.unstubAllGlobals());

test("sendMail posts to Mailjet with auth, sender and base64 attachment", async () => {
  process.env.MAILJET_API_KEY = "k";
  process.env.MAILJET_SECRET_KEY = "s";
  process.env.MAILJET_FROM = "from@x.fr";
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ Messages: [{ Status: "success" }] }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  await sendMail({ to: ["a@x.fr", "a@x.fr", " ", "b@x.fr"], subject: "S", text: "T", attachment: { filename: "f.pdf", bytes: new Uint8Array([37, 80, 68, 70]) } });
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("https://api.mailjet.com/v3.1/send");
  expect((init.headers as Record<string, string>).authorization).toBe("Basic " + Buffer.from("k:s").toString("base64"));
  const msg = JSON.parse(String(init.body)).Messages[0];
  expect(msg.From.Email).toBe("from@x.fr");
  expect(msg.To).toEqual([{ Email: "a@x.fr" }, { Email: "b@x.fr" }]);
  expect(msg.Attachments[0]).toEqual({ ContentType: "application/pdf", Filename: "f.pdf", Base64Content: "JVBERg==" });
});

test("sendMail throws when Mailjet refuses", async () => {
  process.env.MAILJET_API_KEY = "k";
  process.env.MAILJET_SECRET_KEY = "s";
  process.env.MAILJET_FROM = "from@x.fr";
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ErrorMessage: "sender not validated" }), { status: 401 })));
  await expect(sendMail({ to: ["a@x.fr"], subject: "S", text: "T" })).rejects.toThrow(/401/);
});

test("sendMail sends the HTML part when given", async () => {
  process.env.MAILJET_API_KEY = "k";
  process.env.MAILJET_SECRET_KEY = "s";
  process.env.MAILJET_FROM = "from@x.fr";
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ Messages: [{ Status: "success" }] }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  await sendMail({ to: ["a@x.fr"], subject: "S", text: "T", html: "<p>H</p>" });
  const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  expect(JSON.parse(String(init.body)).Messages[0].HTMLPart).toBe("<p>H</p>");
});

test("renderEmail escapes values and includes the button link", async () => {
  const { renderEmail } = await import("@/lib/email-template");
  const { html, text } = renderEmail({ greetingName: "A <b>", title: "T", lead: "L", address: "1 rue X", buttonLabel: "Go", buttonUrl: "https://x/login", paragraphs: ["P"] });
  expect(html).toContain("Bonjour A &lt;b&gt;,");
  expect(html).toContain('href="https://x/login"');
  expect(text).toContain("Go : https://x/login");
});

import { expect, test } from "vitest";
import { PDFDocument } from "pdf-lib";
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import { appendPdfs, extractPages } from "@/lib/pdf/merge";
import { renderLeasePdf } from "@/lib/lease/pdf";
import example from "../private/seed.example.json";
import type { Signature } from "@prisma/client";

async function blank(n: number) {
  const d = await PDFDocument.create();
  for (let i = 0; i < n; i++) d.addPage();
  return d.save();
}
const pages = async (b: Uint8Array) => (await PDFDocument.load(b)).getPageCount();

test("extractPages keeps the inclusive range", async () => {
  expect(await pages(await extractPages(await blank(23), 14, 23))).toBe(10);
});

test("appendPdfs sums pages", async () => {
  expect(await pages(await appendPdfs(await blank(2), [await blank(3), await blank(4)]))).toBe(9);
});

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

test("lease PDF contains the Visale wording, checkbox and certificate", async () => {
  const sig = (role: "OWNER" | "TENANT"): Signature => ({
    id: role, docType: "LEASE", docId: "l", phase: null, role, signerName: role === "OWNER" ? "Bailleur Test" : "Locataire Test",
    mention: "Lu et approuvé", imagePng: PNG, ip: "1.2.3.4", userAgent: "UA", contentHash: "abc123", passwordVerified: false, signedAt: new Date("2026-11-28T09:00:00Z"), userId: null,
  });
  const bytes = await renderLeasePdf({ conditions: example.conditions, ownerFields: { heating: "collectif", iban: "FR76 0000" }, tenants: [{ userId: null, name: example.conditions.tenantName, fields: {}, position: 0 }], solidarity: false }, [sig("OWNER"), sig("TENANT")]);
  expect(Buffer.from(bytes.slice(0, 4)).toString()).toBe("%PDF");
  const text = (await pdfParse(Buffer.from(bytes))).text.replace(/\s+/g, " ");
  expect(text).toContain("Le visa certifié a été remis au bailleur");
  expect(text).toContain("Certificat de signature");
  expect(text).toContain("FR76 0000");
  expect(text).toContain("Locataire Test");
});

test("stampInitials puts the initials on every page, annexes included", async () => {
  const { stampInitials } = await import("@/lib/pdf/merge");
  const { PDFDocument, PDFName, PDFDict } = await import("pdf-lib");
  const d = await PDFDocument.create();
  d.addPage(); d.addPage(); d.addPage();
  const PNG1 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const out = await PDFDocument.load(await stampInitials(await d.save(), [PNG1, PNG1]));
  for (const page of out.getPages()) {
    const xobj = page.node.Resources()?.lookup(PDFName.of("XObject"), PDFDict);
    expect(xobj?.keys().length).toBe(2);
  }
});

test("on annex pages the content is shrunk to make room, and the initials are drawn outside that transform", async () => {
  const { stampInitials } = await import("@/lib/pdf/merge");
  const { PDFDocument, StandardFonts } = await import("pdf-lib");
  const { inflateSync } = await import("node:zlib");
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.Helvetica);
  d.addPage([595, 842]).drawText("PIEDANNEXE", { x: 250, y: 20, size: 9, font: f });
  const PNG1 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const out = await PDFDocument.load(await stampInitials(await d.save(), [PNG1], { makeRoomFromPage: 0 }));
  // flux de contenu de la page, dans l'ordre, décompressés
  const contents = out.getPage(0).node.Contents() as unknown as { asArray: () => unknown[] };
  const ops = contents
    .asArray()
    .map((r) => out.context.lookup(r as never) as unknown as { contents: Uint8Array })
    .map((st) => inflateSync(Buffer.from(st.contents)).toString("latin1"))
    .join("\n")
    .split("\n");
  const PARAPHES = "<5061726170686573>"; // « Paraphes » encodé par pdf-lib
  let depth = 0;
  let shrinkSeen = false;
  let stampDepth = -1;
  for (const op of ops) {
    if (op.trim() === "q") depth++;
    if (op.trim() === "Q") depth--;
    if (/^0\.94 0 0 0\.94 0 0 cm$/.test(op.trim())) shrinkSeen = true;
    if (op.includes(PARAPHES) && stampDepth < 0) stampDepth = depth;
  }
  expect(shrinkSeen).toBe(true); // le contenu de l'annexe est réduit
  expect(stampDepth).toBeGreaterThanOrEqual(0); // le tampon est présent
  // le tampon est dessiné après le « Q » qui referme la réduction : même profondeur qu'au départ (pdf-lib ajoute son propre q/Q autour des textes)
  const at = ops.findIndex((o: string) => o.includes(PARAPHES));
  expect(ops.slice(at - 40, at).some((o: string) => /0\.94 0 0 0\.94/.test(o))).toBe(false);
  expect(stampDepth).toBeLessThanOrEqual(2);
});

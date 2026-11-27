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
    mention: "Lu et approuvé", imagePng: PNG, ip: "1.2.3.4", userAgent: "UA", contentHash: "abc123", passwordVerified: false, signedAt: new Date("2026-11-28T09:00:00Z"),
  });
  const bytes = await renderLeasePdf({ conditions: example.conditions, fields: { heating: "collectif", iban: "FR76 0000" } }, [sig("OWNER"), sig("TENANT")]);
  expect(Buffer.from(bytes.slice(0, 4)).toString()).toBe("%PDF");
  const text = (await pdfParse(Buffer.from(bytes))).text.replace(/\s+/g, " ");
  expect(text).toContain("Le visa certifié a été remis au bailleur");
  expect(text).toContain("Certificat de signature");
  expect(text).toContain("FR76 0000");
  expect(text).toContain("Locataire Test");
});

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export async function appendPdfs(base: Uint8Array, others: Uint8Array[]): Promise<Uint8Array> {
  const out = await PDFDocument.load(base);
  for (const o of others) {
    const src = await PDFDocument.load(o, { ignoreEncryption: true });
    const copied = await out.copyPages(src, src.getPageIndices());
    copied.forEach((p) => out.addPage(p));
  }
  return out.save();
}

export async function extractPages(src: Uint8Array, from: number, to: number): Promise<Uint8Array> {
  const s = await PDFDocument.load(src, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  const idx = Array.from({ length: to - from + 1 }, (_, i) => from - 1 + i);
  (await out.copyPages(s, idx)).forEach((p) => out.addPage(p));
  return out.save();
}

/** Ajoute « Page X / Y » en bas à droite de chaque page (même emplacement que le pied de page). */
export async function stampPageNumbers(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  pages.forEach((page, i) => {
    const text = `Page ${i + 1} / ${pages.length}`;
    const size = 8;
    const { width } = page.getSize();
    page.drawText(text, { x: width - 48 - font.widthOfTextAtSize(text, size), y: 24, size, font, color: rgb(0.47, 0.44, 0.42) });
  });
  return doc.save();
}

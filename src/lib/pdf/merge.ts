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

const ANNEX_SCALE = 0.94;

/**
 * Pages d'annexes (PDF externes) : leur pied de page occupe déjà le bas. On réduit légèrement
 * le contenu (collé en haut, centré) pour libérer une bande où apposer les initiales.
 */
async function makeRoomAtBottom(bytes: Uint8Array, fromPage: number): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  doc.getPages().forEach((page, i) => {
    if (i < fromPage) return;
    const { width, height } = page.getSize();
    page.scaleContent(ANNEX_SCALE, ANNEX_SCALE);
    page.scaleAnnotations(ANNEX_SCALE, ANNEX_SCALE);
    page.translateContent((width * (1 - ANNEX_SCALE)) / 2, height * (1 - ANNEX_SCALE));
  });
  return doc.save();
}

/**
 * Appose les initiales des parties en bas de chaque page (annexes comprises),
 * centrées entre le libellé du pied de page et le numéro de page.
 */
export async function stampInitials(bytes: Uint8Array, initials: string[], opts: { makeRoomFromPage?: number } = {}): Promise<Uint8Array> {
  const pngs = initials.filter(Boolean);
  if (!pngs.length) return bytes;
  // passe séparée : rechargé, chaque page reçoit un nouveau flux de dessin, hors des transformations
  const prepared = opts.makeRoomFromPage !== undefined ? await makeRoomAtBottom(bytes, opts.makeRoomFromPage) : bytes;
  const doc = await PDFDocument.load(prepared, { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const images = await Promise.all(pngs.map((p) => doc.embedPng(Buffer.from(p.replace(/^data:image\/png;base64,/, ""), "base64"))));
  const boxW = 46;
  const boxH = 20;
  const gap = 6;
  const label = "Paraphes";
  const labelW = font.widthOfTextAtSize(label, 6.5);
  for (const page of doc.getPages()) {
    const { width } = page.getSize();
    const total = labelW + gap + images.length * boxW + (images.length - 1) * gap;
    let x = (width - total) / 2;
    const y = 14;
    page.drawText(label, { x, y: y + 7, size: 6.5, font, color: rgb(0.47, 0.44, 0.42) });
    x += labelW + gap;
    for (const img of images) {
      page.drawRectangle({ x, y, width: boxW, height: boxH, borderColor: rgb(0.82, 0.82, 0.82), borderWidth: 0.5, color: rgb(1, 1, 1) });
      const scale = Math.min((boxW - 4) / img.width, (boxH - 4) / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      page.drawImage(img, { x: x + (boxW - w) / 2, y: y + (boxH - h) / 2, width: w, height: h });
      x += boxW + gap;
    }
  }
  return doc.save();
}

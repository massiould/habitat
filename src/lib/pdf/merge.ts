import { PDFDocument } from "pdf-lib";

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

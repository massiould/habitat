// Usage : npx tsx scripts/upload-annexes.ts <notice.pdf> <ddt.pdf> <errial.pdf>
import { readFileSync } from "node:fs";
import { db } from "../src/lib/db";
import { LEGACY_ACCOUNT_ID } from "../src/lib/access";
import { putObject } from "../src/lib/r2";
import { extractPages } from "../src/lib/pdf/merge";

async function main() {
  const [notice, ddt, errial] = process.argv.slice(2);
  if (!notice || !ddt || !errial) throw new Error("Usage : upload-annexes <notice.pdf> <ddt.pdf> <errial.pdf>");
  const items = [
    { position: 1, title: "Notice d'information", key: "annexes/1-notice.pdf", bytes: readFileSync(notice) },
    { position: 2, title: "Diagnostic de performance énergétique", key: "annexes/2-dpe.pdf", bytes: await extractPages(readFileSync(ddt), 14, 23) },
    { position: 3, title: "État des risques", key: "annexes/3-errial.pdf", bytes: readFileSync(errial) },
  ];
  const property = await db.property.findFirst({ where: { accountId: LEGACY_ACCOUNT_ID } });
  if (!property) throw new Error("Aucun bien : lancez d'abord le seed");
  await db.annex.deleteMany();
  for (const it of items) {
    await putObject(it.key, it.bytes, "application/pdf");
    await db.annex.create({ data: { title: it.title, position: it.position, r2Key: it.key, propertyId: property.id } });
    console.log("✓", it.title);
  }
}

main().finally(() => db.$disconnect());

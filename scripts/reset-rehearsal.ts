// Remet à zéro les données de répétition, en gardant les conditions du bail et les annexes.
// Usage : npx tsx scripts/reset-rehearsal.ts --yes
import { db } from "../src/lib/db";
import { initialValues } from "../src/lib/inventory/template";

async function main() {
  if (!process.argv.includes("--yes")) throw new Error("Ajoutez --yes pour confirmer la remise à zéro");
  await db.$transaction(async (tx) => {
    await tx.signature.deleteMany();
    await tx.photo.deleteMany();
    await tx.lease.updateMany({ data: { ownerFields: {}, tenantFields: {}, lockedAt: null, pdfKey: null } });
    await tx.inventory.updateMany({ data: { values: initialValues(), entreeLockedAt: null, entreePdfKey: null } });
    await tx.leaseTenant.deleteMany({ where: { user: { role: "TENANT" } } });
    await tx.user.deleteMany({ where: { role: "TENANT" } });
  });
  console.log("Données de répétition effacées (les fichiers R2 restent, sans référence).");
}
main().finally(() => db.$disconnect());

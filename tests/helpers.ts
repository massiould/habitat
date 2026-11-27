import { db } from "@/lib/db";

export async function resetDb() {
  await db.$executeRawUnsafe(
    'TRUNCATE "User","Lease","Signature","Inventory","Photo","Annex" RESTART IDENTITY CASCADE',
  );
}

import { db } from "@/lib/db";

export async function resetDb() {
  await db.$executeRawUnsafe(
    'TRUNCATE "User","Lease","Signature","Inventory","Photo","Annex","RentReceipt","Account","AccountMember","Property","Unit","LeaseTenant","Issue","IssueMessage","IssuePhoto" RESTART IDENTITY CASCADE',
  );
}

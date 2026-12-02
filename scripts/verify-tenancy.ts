// Usage : DATABASE_URL=... npx tsx scripts/verify-tenancy.ts [--snapshot f.json | --expect f.json]
import { readFileSync, writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";

const OLD = ["User", "Lease", "Signature", "Inventory", "Photo", "Annex", "RentReceipt"];
const NEW = ["Account", "AccountMember", "Property", "Unit", "LeaseTenant"];
const db = new PrismaClient();

const num = async (sql: string) => Number((await db.$queryRawUnsafe<{ n: bigint }[]>(sql))[0].n);
const count = (t: string) => num(`SELECT count(*) AS n FROM "${t}"`);

async function counts(tables: string[]) {
  const out: Record<string, number> = {};
  for (const t of tables) out[t] = await count(t);
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
  const snapshot = flag("--snapshot");
  const expectFile = flag("--expect");
  const errors: string[] = [];

  if (snapshot) {
    const c = await counts(OLD);
    writeFileSync(snapshot, JSON.stringify(c, null, 2));
    console.log("Instantané :", c);
    return;
  }

  const all = await counts([...OLD, ...NEW]);
  console.table(all);

  const checks: [string, string][] = [
    ["baux sans bien existant", `SELECT count(*) AS n FROM "Lease" l WHERE NOT EXISTS (SELECT 1 FROM "Property" p WHERE p.id = l."propertyId")`],
    ["biens sans compte existant", `SELECT count(*) AS n FROM "Property" p WHERE NOT EXISTS (SELECT 1 FROM "Account" a WHERE a.id = p."accountId")`],
    ["bailleurs (OWNER) sans compte", `SELECT count(*) AS n FROM "User" u WHERE u.role = 'OWNER' AND NOT EXISTS (SELECT 1 FROM "AccountMember" m WHERE m."userId" = u.id)`],
    ["locataires (TENANT) sans bail", `SELECT count(*) AS n FROM "User" u WHERE u.role = 'TENANT' AND NOT EXISTS (SELECT 1 FROM "LeaseTenant" t WHERE t."userId" = u.id)`],
    ["annexes sans bien (alors qu'un bien existe)", `SELECT count(*) AS n FROM "Annex" a WHERE a."propertyId" IS NULL AND EXISTS (SELECT 1 FROM "Property")`],
    ["états des lieux sans bail", `SELECT count(*) AS n FROM "Inventory" i WHERE NOT EXISTS (SELECT 1 FROM "Lease" l WHERE l.id = i."leaseId")`],
    ["quittances sans bail", `SELECT count(*) AS n FROM "RentReceipt" r WHERE NOT EXISTS (SELECT 1 FROM "Lease" l WHERE l.id = r."leaseId")`],
    ["photos sans état des lieux ni bail", `SELECT count(*) AS n FROM "Photo" p WHERE NOT EXISTS (SELECT 1 FROM "Inventory" i JOIN "Lease" l ON l.id = i."leaseId" WHERE i.id = p."inventoryId")`],
    [
      "bien repris sans identité du bailleur (alors que son bail a un ownerName)",
      `SELECT count(*) AS n FROM "Property" p JOIN "Lease" l ON l."propertyId" = p.id WHERE p."accountId" = 'acc_legacy' AND COALESCE(p.owner->>'ownerName', '') = '' AND COALESCE(l.conditions->>'ownerName', '') <> ''`,
    ],
    ["compte acc_legacy non exonéré", `SELECT count(*) AS n FROM "Account" WHERE id = 'acc_legacy' AND "billingExempt" = false`],
  ];
  for (const [label, sql] of checks) {
    const n = await num(sql);
    console.log(`${n === 0 ? "OK  " : "FAIL"} ${label} : ${n}`);
    if (n !== 0) errors.push(`${label} : ${n}`);
  }

  if (expectFile) {
    const before: Record<string, number> = JSON.parse(readFileSync(expectFile, "utf8"));
    for (const t of OLD) {
      const ok = before[t] === all[t];
      console.log(`${ok ? "OK  " : "FAIL"} ${t} : avant ${before[t]}, après ${all[t]}`);
      if (!ok) errors.push(`${t} : avant ${before[t]}, après ${all[t]}`);
    }
    const unsigned = await num(`SELECT count(*) AS n FROM "Signature" WHERE "userId" IS NULL`);
    const sigOk = unsigned === before.Signature;
    console.log(`${sigOk ? "OK  " : "FAIL"} signatures sans userId : ${unsigned}, signatures avant : ${before.Signature}`);
    if (!sigOk) errors.push(`signatures sans userId : ${unsigned}, avant ${before.Signature}`);
  }

  if (errors.length) {
    console.error(`\n${errors.length} invariant(s) violé(s)`);
    process.exitCode = 1;
  } else console.log("\nInvariants OK");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());

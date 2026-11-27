import { readFileSync } from "node:fs";
import { db } from "../src/lib/db";
import type { LeaseConditions } from "../src/lib/lease/template";
import { INVENTORY_STRUCTURE, initialValues } from "../src/lib/inventory/template";

export async function seed(input: { conditions: LeaseConditions }) {
  let lease = await db.lease.findFirst();
  if (!lease) lease = await db.lease.create({ data: { conditions: input.conditions } });
  const inv = await db.inventory.findFirst({ where: { leaseId: lease.id } });
  if (!inv)
    await db.inventory.create({
      data: { leaseId: lease.id, structure: INVENTORY_STRUCTURE, values: initialValues() },
    });
  return lease;
}

if (process.argv[1]?.endsWith("seed.ts")) {
  const file = process.argv[2] ?? "private/seed.json";
  seed(JSON.parse(readFileSync(file, "utf8")))
    .then((l) => console.log("Bail prêt :", l.id))
    .finally(() => db.$disconnect());
}

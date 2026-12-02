import { readFileSync } from "node:fs";
import { db } from "../src/lib/db";
import { LEGACY_ACCOUNT_ID } from "../src/lib/access";
import type { LeaseConditions } from "../src/lib/lease/template";
import { INVENTORY_STRUCTURE, initialValues } from "../src/lib/inventory/template";
import { DESCRIPTION_KEYS, OWNER_KEYS } from "../src/lib/property";

// Note : la migration 20261202090000 utilise split_part sans trim ; seed() trim en plus (cosmétique).
/** Libellé du bien : texte avant le premier « — » du résumé du logement. */
function propertyLabel(summary: string | undefined) {
  return (summary ?? "").split(" — ")[0].trim() || "Mon logement";
}

/** Identité et description du bien, tirées des conditions du bail (comme la migration 20261203090000). */
function propertyDetails(c: LeaseConditions) {
  const src = c as unknown as Record<string, string | undefined>;
  return {
    owner: Object.fromEntries(OWNER_KEYS.map((k) => [k, src[k] ?? ""])),
    description: Object.fromEntries(DESCRIPTION_KEYS.map((k) => [k, src[k] ?? ""])),
  };
}

export async function seed(input: { conditions: LeaseConditions }, opts: { accountId?: string } = {}) {
  const accountId = opts.accountId ?? LEGACY_ACCOUNT_ID;
  await db.account.upsert({
    where: { id: accountId },
    update: {},
    create: { id: accountId, name: "Compte principal", billingExempt: true },
  });
  let lease = await db.lease.findFirst({ where: { property: { accountId } } });
  if (!lease) {
    let property = await db.property.findFirst({ where: { accountId } });
    if (!property)
      property = await db.property.create({
        data: {
          accountId,
          label: propertyLabel(input.conditions.dwellingSummary),
          address: input.conditions.address ?? "",
          ...propertyDetails(input.conditions),
          inventoryTemplate: INVENTORY_STRUCTURE,
        },
      });
    lease = await db.lease.create({ data: { conditions: input.conditions, propertyId: property.id } });
  }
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

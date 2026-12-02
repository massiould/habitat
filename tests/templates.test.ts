import { beforeEach, expect, test } from "vitest";
import { LEASE_FIELDS, leaseSections } from "@/lib/lease/template";
import { INVENTORY_STRUCTURE, INVENTORY_PREFILL } from "@/lib/inventory/template";
import { seed } from "../scripts/seed";
import example from "../private/seed.example.json";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";

beforeEach(resetDb);

test("tenant fills exactly 4 fields", () => {
  expect(LEASE_FIELDS.filter((f) => f.filledBy === "TENANT").map((f) => f.key)).toEqual([
    "tenantBirth",
    "tenantAddress",
    "tenantEmail",
    "tenantPhone",
  ]);
});

test("lease text has the Visale wording change and empty fields as dots", () => {
  const text = JSON.stringify(leaseSections(example.conditions, {}, [], { solidarity: true }));
  expect(text).toContain("Le visa certifié a été remis au bailleur");
  expect(text).not.toContain("est annexé au présent bail");
  expect(text).toContain("…");
});

test("annex list has no copropriété extract (not provided)", () => {
  const text = JSON.stringify(leaseSections(example.conditions, {}, [], { solidarity: true }));
  expect(text).not.toContain("extrait du règlement de copropriété");
  expect(text).toContain("transmis séparément.");
});

test("lease text interpolates values and checkbox choices", () => {
  const text = JSON.stringify(leaseSections(example.conditions, { iban: "FR76 TEST", heating: "collectif" }, [], { solidarity: true }));
  expect(text).toContain("FR76 TEST");
  expect(text).toContain("☒ collectif");
  expect(text).toContain("☐ individuel électrique");
});

test("inventory structure matches the source document", () => {
  expect(INVENTORY_STRUCTURE.rooms.map((r) => r.key)).toEqual([
    "entree", "sejour", "chambre1", "chambre2", "sdb", "wc", "balcon", "parking",
  ]);
  expect(INVENTORY_STRUCTURE.furniture).toHaveLength(36);
  expect(INVENTORY_STRUCTURE.meters).toHaveLength(5);
  expect(INVENTORY_STRUCTURE.keys).toHaveLength(5);
  expect(INVENTORY_PREFILL["furn.lit160"]).toMatchObject({ qty: "1", entree: "B", obs: "Très bon état" });
});

test("seed is idempotent", async () => {
  await seed(example);
  await seed(example);
  expect(await db.lease.count()).toBe(1);
  expect(await db.inventory.count()).toBe(1);
  const inv = await db.inventory.findFirstOrThrow();
  expect((inv.values as Record<string, string>)["furn.frigo.entree"]).toBe("N");
});

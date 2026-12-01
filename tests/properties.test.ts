import { beforeEach, expect, test, vi } from "vitest";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";
import example from "../private/seed.example.json";
import { seed } from "../scripts/seed";
import { as, makeAccount } from "./fixtures";

vi.mock("@/lib/session", async () => {
  const { session } = await import("./session-state");
  return { getSession: async () => session };
});

import { GET } from "@/app/api/properties/route";

beforeEach(resetDb);

test("le bailleur ne voit que les biens de son compte", async () => {
  const a = await makeAccount("a");
  await makeAccount("b");
  as(a.owner);
  const res = await GET();
  expect(res.status).toBe(200);
  const { properties } = await res.json();
  expect(properties).toHaveLength(1);
  expect(properties[0].label).toBe("Bien a");
  expect(properties[0].rentalMode).toBe("ENTIER");
  expect(properties[0].leases).toEqual([{ id: a.lease.id, status: "BROUILLON", tenantNames: "Locataire a" }]);
});

test("un bail verrouillé est signé", async () => {
  const a = await makeAccount("a");
  await db.lease.update({ where: { id: a.lease.id }, data: { lockedAt: new Date() } });
  as(a.owner);
  const { properties } = await (await GET()).json();
  expect(properties[0].leases[0].status).toBe("SIGNE");
});

test("un locataire reçoit 403", async () => {
  const a = await makeAccount("a");
  as(a.tenant);
  expect((await GET()).status).toBe(403);
});

test("seed nomme le bien historique d'après le résumé du logement", async () => {
  await seed(example);
  const p = await db.property.findFirstOrThrow();
  expect(p.label).toBe("T2 meublé de 40 m²");
});

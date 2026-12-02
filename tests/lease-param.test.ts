import { beforeEach, expect, test, vi } from "vitest";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";
import example from "../private/seed.example.json";
import { INVENTORY_STRUCTURE, initialValues } from "@/lib/inventory/template";
import { as, makeAccount } from "./fixtures";
import { leaseIdFrom } from "@/lib/lease-param";
import { withLease } from "@/components/useLeaseId";

vi.mock("@/lib/session", async () => {
  const { session } = await import("./session-state");
  return { getSession: async () => session };
});

import { GET as leaseGet } from "@/app/api/lease/route";
import { PATCH as fieldsPatch } from "@/app/api/lease/fields/route";
import { GET as inventoryGet } from "@/app/api/inventory/route";
import { GET as myLeases } from "@/app/api/me/leases/route";

beforeEach(resetDb);

const url = (path: string, lease?: string) => `http://x${path}${lease ? `?lease=${lease}` : ""}`;
const patch = (path: string, lease: string, body: unknown) => new Request(url(path, lease), { method: "PATCH", body: JSON.stringify(body) });

/** Compte A avec deux baux (A et B, sur deux biens), plus un autre compte. */
async function twoLeases() {
  const x = await makeAccount("A");
  const other = await makeAccount("Z");
  const prop = await db.property.create({ data: { accountId: x.accountId, label: "Second bien", address: "2 rue Bis" } });
  const leaseB = await db.lease.create({ data: { conditions: { ...example.conditions, ownerName: "Bailleur A", tenantName: "Locataire B", address: "2 rue Bis" }, propertyId: prop.id } });
  await db.inventory.create({ data: { leaseId: leaseB.id, structure: INVENTORY_STRUCTURE, values: initialValues() } });
  return { ...x, leaseA: x.lease, leaseB, other };
}

test("leaseIdFrom et withLease", () => {
  expect(leaseIdFrom(new Request("http://x/api/lease"))).toBeUndefined();
  expect(leaseIdFrom(new Request("http://x/api/lease?lease="))).toBeUndefined();
  expect(leaseIdFrom(new Request("http://x/api/lease?lease=abc"))).toBe("abc");
  expect(withLease("/api/lease", null)).toBe("/api/lease");
  expect(withLease("/api/lease", "abc")).toBe("/api/lease?lease=abc");
  expect(withLease("/api/x?a=1", "a b")).toBe("/api/x?a=1&lease=a%20b");
});

test("plusieurs baux : sans paramètre → 409, avec → le bon bail", async () => {
  const x = await twoLeases();
  as(x.owner);
  const r = await leaseGet(new Request(url("/api/lease")));
  expect(r.status).toBe(409);
  expect((await r.json()).error).toBe("Plusieurs baux : précisez lequel");

  const a = await leaseGet(new Request(url("/api/lease", x.leaseA.id)));
  expect(a.status).toBe(200);
  expect((await a.json()).names.tenant).toBe("Locataire A");
  const b = await leaseGet(new Request(url("/api/lease", x.leaseB.id)));
  expect((await b.json()).names.tenant).toBe("Locataire B");
});

test("PATCH /api/lease/fields?lease=A modifie A, pas B", async () => {
  const x = await twoLeases();
  as(x.owner);
  const r = await fieldsPatch(patch("/api/lease/fields", x.leaseA.id, { key: "ownerPhone", value: "0600000000" }));
  expect(r.status).toBe(200);
  expect(((await db.lease.findUniqueOrThrow({ where: { id: x.leaseA.id } })).ownerFields as Record<string, string>).ownerPhone).toBe("0600000000");
  expect((await db.lease.findUniqueOrThrow({ where: { id: x.leaseB.id } })).ownerFields).toEqual({});
});

test("GET /api/inventory?lease=<bail d'un autre compte> → 404", async () => {
  const x = await twoLeases();
  as(x.owner);
  expect((await inventoryGet(new Request(url("/api/inventory", x.other.lease.id)))).status).toBe(404);
  const ok = await inventoryGet(new Request(url("/api/inventory", x.leaseB.id)));
  expect(ok.status).toBe(200);
});

test("GET /api/me/leases : ses baux uniquement (bailleur et locataire)", async () => {
  const x = await twoLeases();
  as(x.owner);
  const r = await myLeases();
  expect(r.status).toBe(200);
  const { leases } = await r.json();
  expect(leases.map((l: { id: string }) => l.id).sort()).toEqual([x.leaseA.id, x.leaseB.id].sort());
  const a = leases.find((l: { id: string }) => l.id === x.leaseA.id);
  expect(a).toMatchObject({ status: "BROUILLON", address: "A rue du Test" });
  expect(typeof a.label).toBe("string");

  await db.lease.update({ where: { id: x.leaseB.id }, data: { lockedAt: new Date() } });
  const again = (await (await myLeases()).json()).leases;
  expect(again.find((l: { id: string }) => l.id === x.leaseB.id).status).toBe("SIGNE");

  as(x.tenant);
  const t = (await (await myLeases()).json()).leases;
  expect(t.map((l: { id: string }) => l.id)).toEqual([x.leaseA.id]);
});

test("locataire avec un seul bail : GET /api/lease sans paramètre → 200", async () => {
  const x = await twoLeases();
  as(x.tenant);
  const r = await leaseGet(new Request(url("/api/lease")));
  expect(r.status).toBe(200);
  expect((await r.json()).names.tenant).toBe("Locataire A");
  // et le bail B (même compte, pas le sien) reste invisible
  expect((await leaseGet(new Request(url("/api/lease", x.leaseB.id)))).status).toBe(404);
});

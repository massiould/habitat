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

import { GET, POST } from "@/app/api/properties/route";
import { GET as getOne, PATCH as patchOne } from "@/app/api/properties/[id]/route";
import { POST as postUnit, PATCH as patchUnit, DELETE as deleteUnit } from "@/app/api/properties/[id]/units/route";

const req = (method: string, body?: unknown) =>
  new Request("http://x/api", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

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

test("POST crée le bien dans le compte de l'acteur, puis GET le liste", async () => {
  const a = await makeAccount("a");
  as(a.owner);
  const res = await POST(req("POST", { label: "Villa Test", address: "3 rue du Test", rentalMode: "CHAMBRES", defaultLeaseType: "VIDE" }));
  expect(res.status).toBe(200);
  const { id } = await res.json();
  const p = await db.property.findUniqueOrThrow({ where: { id } });
  expect(p.accountId).toBe(a.accountId);
  expect(p.rentalMode).toBe("CHAMBRES");
  expect(p.defaultLeaseType).toBe("VIDE");
  expect((p.description as { address: string }).address).toBe("3 rue du Test");
  const { properties } = await (await GET()).json();
  expect(properties.map((x: { id: string }) => x.id)).toContain(id);
});

test("POST refuse un nom vide ou un mode inconnu (422) et un locataire (403)", async () => {
  const a = await makeAccount("a");
  as(a.owner);
  expect((await POST(req("POST", { label: "  ", address: "x", rentalMode: "ENTIER", defaultLeaseType: "MEUBLE" }))).status).toBe(422);
  expect((await POST(req("POST", { label: "X", address: "x", rentalMode: "AUTRE", defaultLeaseType: "MEUBLE" }))).status).toBe(422);
  as(a.tenant);
  expect((await POST(req("POST", { label: "X", address: "x", rentalMode: "ENTIER", defaultLeaseType: "MEUBLE" }))).status).toBe(403);
});

test("le bailleur B reçoit 404 sur le bien de A (fiche, modification, chambres)", async () => {
  const a = await makeAccount("a");
  const b = await makeAccount("b");
  const propertyId = (await db.lease.findUniqueOrThrow({ where: { id: a.lease.id } })).propertyId;
  const unit = await db.unit.create({ data: { propertyId, label: "Chambre A" } });
  as(b.owner);
  expect((await getOne(req("GET"), ctx(propertyId))).status).toBe(404);
  expect((await patchOne(req("PATCH", { label: "Pirate" }), ctx(propertyId))).status).toBe(404);
  expect((await postUnit(req("POST", { label: "C" }), ctx(propertyId))).status).toBe(404);
  expect((await patchUnit(req("PATCH", { id: unit.id, label: "Pirate" }), ctx(propertyId))).status).toBe(404);
  expect((await deleteUnit(req("DELETE", { id: unit.id }), ctx(propertyId))).status).toBe(404);
  expect((await db.property.findUniqueOrThrow({ where: { id: propertyId } })).label).toBe("Bien a");
  expect(await db.unit.count({ where: { id: unit.id } })).toBe(1);
});

test("PATCH met à jour owner.iban, la description, et refuse une clé inconnue (422)", async () => {
  const a = await makeAccount("a");
  const propertyId = (await db.lease.findUniqueOrThrow({ where: { id: a.lease.id } })).propertyId;
  as(a.owner);
  expect((await patchOne(req("PATCH", { owner: { iban: "FR76 TEST" }, description: { surface: "40 m²" }, label: "Nouveau nom" }), ctx(propertyId))).status).toBe(200);
  const p = await db.property.findUniqueOrThrow({ where: { id: propertyId } });
  expect((p.owner as { iban: string }).iban).toBe("FR76 TEST");
  expect((p.description as { surface: string }).surface).toBe("40 m²");
  expect(p.label).toBe("Nouveau nom");
  expect((await patchOne(req("PATCH", { owner: { inconnu: "x" } }), ctx(propertyId))).status).toBe(422);
  expect((await patchOne(req("PATCH", { description: { inconnu: "x" } }), ctx(propertyId))).status).toBe(422);
  expect((await patchOne(req("PATCH", { owner: { iban: "x".repeat(501) } }), ctx(propertyId))).status).toBe(422);
  const body = await (await getOne(req("GET"), ctx(propertyId))).json();
  expect(body.owner.iban).toBe("FR76 TEST");
  expect(body.leases).toEqual([{ id: a.lease.id, unitId: null, status: "BROUILLON", tenantNames: "Locataire a" }]);
});

test("changer de mode est refusé (409) si le bien a un bail, accepté sinon", async () => {
  const a = await makeAccount("a");
  const propertyId = (await db.lease.findUniqueOrThrow({ where: { id: a.lease.id } })).propertyId;
  as(a.owner);
  expect((await patchOne(req("PATCH", { rentalMode: "CHAMBRES" }), ctx(propertyId))).status).toBe(409);
  const { id } = await (await POST(req("POST", { label: "Vide", address: "", rentalMode: "ENTIER", defaultLeaseType: "MEUBLE" }))).json();
  expect((await patchOne(req("PATCH", { rentalMode: "CHAMBRES" }), ctx(id))).status).toBe(200);
  expect((await db.property.findUniqueOrThrow({ where: { id } })).rentalMode).toBe("CHAMBRES");
});

test("chambres : refusées en mode ENTIER (409), créées, modifiées en mode CHAMBRES", async () => {
  const a = await makeAccount("a");
  const entier = (await db.lease.findUniqueOrThrow({ where: { id: a.lease.id } })).propertyId;
  as(a.owner);
  expect((await postUnit(req("POST", { label: "C1" }), ctx(entier))).status).toBe(409);
  const { id: pid } = await (await POST(req("POST", { label: "Coloc", address: "", rentalMode: "CHAMBRES", defaultLeaseType: "MEUBLE" }))).json();
  const res = await postUnit(req("POST", { label: "Chambre 1" }), ctx(pid));
  expect(res.status).toBe(200);
  const { id } = await res.json();
  expect((await patchUnit(req("PATCH", { id, label: "Chambre bleue", description: "12 m²" }), ctx(pid))).status).toBe(200);
  const u = await db.unit.findUniqueOrThrow({ where: { id } });
  expect([u.label, u.description]).toEqual(["Chambre bleue", "12 m²"]);
  const body = await (await getOne(req("GET"), ctx(pid))).json();
  expect(body.units).toEqual([{ id, label: "Chambre bleue", description: "12 m²", rooms: [] }]);
  expect((await postUnit(req("POST", { label: "" }), ctx(pid))).status).toBe(422);
});

test("supprimer une chambre qui a un bail est refusé (409), sinon accepté", async () => {
  const a = await makeAccount("a");
  const pid = (await db.lease.findUniqueOrThrow({ where: { id: a.lease.id } })).propertyId;
  const busy = await db.unit.create({ data: { propertyId: pid, label: "Occupée" } });
  const free = await db.unit.create({ data: { propertyId: pid, label: "Libre" } });
  await db.lease.update({ where: { id: a.lease.id }, data: { unitId: busy.id } });
  as(a.owner);
  expect((await deleteUnit(req("DELETE", { id: busy.id }), ctx(pid))).status).toBe(409);
  expect((await deleteUnit(req("DELETE", { id: free.id }), ctx(pid))).status).toBe(200);
  expect(await db.unit.count({ where: { propertyId: pid } })).toBe(1);
});

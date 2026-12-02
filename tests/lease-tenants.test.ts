import { beforeEach, expect, test, vi } from "vitest";
import bcrypt from "bcryptjs";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";
import { as, makeAccount, viewOf } from "./fixtures";
import { STARTER_STRUCTURE } from "@/lib/inventory/template";

vi.mock("@/lib/session", async () => {
  const { session } = await import("./session-state");
  return { getSession: async () => session };
});

import { POST as createLease } from "@/app/api/properties/[id]/leases/route";
import { GET as listTenants, POST as invite, DELETE as remove } from "@/app/api/lease/tenants/route";
import { POST as reset } from "@/app/api/lease/tenants/reset/route";
import { GET as myLeases } from "@/app/api/me/leases/route";
import { getLease } from "@/lib/lease/store";
import { inviteTenant, removeTenant, resetTenantPassword, verifyCredentials } from "@/lib/auth";

beforeEach(resetDb);

const json = (method: string, url: string, body?: unknown) =>
  new Request(url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const tenantsUrl = (lease: string) => `http://x/api/lease/tenants?lease=${lease}`;

const OWNER = { ownerName: "Madame Test BAILLEUR", ownerBirth: "01/01/1970", ownerStreet: "1 rue du Bailleur", ownerCity: "Testville", ownerEmail: "bailleur@exemple.test", ownerPhone: "0600000000", iban: "FR76 0000 0000 TEST" };
const DESCRIPTION = { dwellingSummary: "T3 de test", address: "5 rue du Test, 00000 Testville", surface: "60 m²" };
const TEMPLATE = { ...STARTER_STRUCTURE, rooms: [{ key: "salon", title: "Salon", elements: [] }] };

/** Compte A dont le bien ENTIER a une identité, une description et un modèle d'EDL. */
async function setup() {
  const a = await makeAccount("a");
  const propertyId = a.lease.propertyId;
  await db.property.update({ where: { id: propertyId }, data: { owner: OWNER, description: DESCRIPTION, inventoryTemplate: TEMPLATE } });
  return { ...a, propertyId };
}

async function newLease(owner: Parameters<typeof as>[0], propertyId: string, body: unknown = {}) {
  as(owner);
  const res = await createLease(json("POST", "http://x", body), ctx(propertyId));
  return res;
}

test("POST /api/properties/<ENTIER>/leases crée le bail et son état des lieux depuis le bien", async () => {
  const a = await setup();
  const res = await newLease(a.owner, a.propertyId);
  expect(res.status).toBe(200);
  const { id } = await res.json();
  const l = await db.lease.findUniqueOrThrow({ where: { id } });
  expect(l.propertyId).toBe(a.propertyId);
  expect(l.unitId).toBeNull();
  expect(l.type).toBe("MEUBLE");
  expect(l.ownerFields).toEqual({ ownerStreet: OWNER.ownerStreet, ownerEmail: OWNER.ownerEmail, ownerPhone: OWNER.ownerPhone, iban: OWNER.iban });
  const c = l.conditions as Record<string, string>;
  expect(c).toMatchObject({ ...DESCRIPTION, ownerName: OWNER.ownerName, ownerBirth: OWNER.ownerBirth, ownerCity: OWNER.ownerCity, tenantName: "", rent: "", tenantAddressInPlace: DESCRIPTION.address });
  expect(c.iban).toBeUndefined();
  const inv = await db.inventory.findFirstOrThrow({ where: { leaseId: id } });
  expect(inv.structure).toEqual(TEMPLATE);
  expect(inv.values).toEqual({ "ident.type": "Entrée" });
  // ENTIER : pas de chambre
  expect((await newLease(a.owner, a.propertyId, { unitId: "x" })).status).toBe(422);
});

test("bien CHAMBRES : unitId obligatoire et du même bien, résumé préfixé par la chambre", async () => {
  const a = await makeAccount("a");
  const p = await db.property.create({ data: { accountId: a.accountId, label: "Coloc", address: "", rentalMode: "CHAMBRES", description: DESCRIPTION } });
  const room = { key: "ch1", title: "Chambre 1", elements: [] };
  const unit = await db.unit.create({ data: { propertyId: p.id, label: "Chambre bleue", rooms: [room] } });
  const other = await db.unit.create({ data: { propertyId: a.lease.propertyId, label: "Ailleurs" } });
  expect((await newLease(a.owner, p.id)).status).toBe(422);
  expect((await newLease(a.owner, p.id, { unitId: other.id })).status).toBe(422);
  const res = await newLease(a.owner, p.id, { unitId: unit.id });
  expect(res.status).toBe(200);
  const { id } = await res.json();
  const l = await db.lease.findUniqueOrThrow({ where: { id } });
  expect(l.unitId).toBe(unit.id);
  expect((l.conditions as Record<string, string>).dwellingSummary).toBe("Chambre bleue — T3 de test");
  const inv = await db.inventory.findFirstOrThrow({ where: { leaseId: id } });
  expect((inv.structure as typeof STARTER_STRUCTURE).rooms[0]).toEqual(room);
});

test("le bailleur B reçoit 404 en créant un bail sur le bien de A", async () => {
  const a = await setup();
  const b = await makeAccount("b");
  expect((await newLease(b.owner, a.propertyId)).status).toBe(404);
  expect(await db.lease.count({ where: { propertyId: a.propertyId } })).toBe(1);
});

test("inviter deux locataires sur un bail ENTIER : deux rattachements, aucun supprimé, noms joints", async () => {
  const a = await setup();
  const { id } = await (await newLease(a.owner, a.propertyId)).json();
  const r1 = await invite(json("POST", tenantsUrl(id), { fullName: "Alice Martin", email: "Alice@Exemple.test " }));
  expect(r1.status).toBe(200);
  const first = await r1.json();
  expect(first.existing).toBe(false);
  expect(first.username).toMatch(/^locataire-\d{4}$/);
  expect(first.password).toHaveLength(12);
  const r2 = await invite(json("POST", tenantsUrl(id), { fullName: "Bob Durand", email: "bob@exemple.test" }));
  expect(r2.status).toBe(200);
  const second = await r2.json();
  const rows = await db.leaseTenant.findMany({ where: { leaseId: id }, orderBy: { position: "asc" } });
  expect(rows.map((r) => [r.userId, r.fullName, r.fields])).toEqual([
    [first.userId, "Alice Martin", { tenantEmail: "alice@exemple.test" }],
    [second.userId, "Bob Durand", { tenantEmail: "bob@exemple.test" }],
  ]);
  const alice = await db.user.findUniqueOrThrow({ where: { id: first.userId } });
  expect(alice).toMatchObject({ role: "TENANT", mustChangePassword: true, email: "alice@exemple.test", emailVerifiedAt: null });
  expect(await verifyCredentials(first.username, first.password)).not.toBeNull();
  const l = await db.lease.findUniqueOrThrow({ where: { id } });
  expect((l.conditions as Record<string, string>).tenantName).toBe("Alice Martin et Bob Durand");
  // trois noms
  await invite(json("POST", tenantsUrl(id), { fullName: "Chloé Petit", email: "chloe@exemple.test" }));
  const l3 = await db.lease.findUniqueOrThrow({ where: { id } });
  expect((l3.conditions as Record<string, string>).tenantName).toBe("Alice Martin, Bob Durand et Chloé Petit");
  const view = await getLease(a.owner, id);
  expect(view.tenants.map((t) => [t.name, t.position, t.fields.tenantEmail])).toEqual([
    ["Alice Martin", 1, "alice@exemple.test"],
    ["Bob Durand", 2, "bob@exemple.test"],
    ["Chloé Petit", 3, "chloe@exemple.test"],
  ]);
  // liste du bailleur
  const list = await (await listTenants(new Request(tenantsUrl(id)))).json();
  expect(list.tenants[0]).toEqual({ userId: first.userId, name: "Alice Martin", email: "alice@exemple.test", emailVerified: false, ownPassword: false });
});

test("inviter sur un bail existant garde son locataire actuel", async () => {
  const a = await setup();
  as(a.owner);
  const res = await invite(json("POST", tenantsUrl(a.lease.id), { fullName: "Bob Durand", email: "bob@exemple.test" }));
  expect(res.status).toBe(200);
  expect(await db.user.findUnique({ where: { id: a.tenant.id } })).not.toBeNull();
  expect(await db.leaseTenant.count({ where: { leaseId: a.lease.id } })).toBe(2);
  const l = await db.lease.findUniqueOrThrow({ where: { id: a.lease.id } });
  expect((l.conditions as Record<string, string>).tenantName).toBe("Locataire a et Bob Durand");
});

test("refus : nom vide ou email invalide (422), email déjà locataire du bail (409)", async () => {
  const a = await setup();
  const { id } = await (await newLease(a.owner, a.propertyId)).json();
  expect((await invite(json("POST", tenantsUrl(id), { fullName: " ", email: "x@exemple.test" }))).status).toBe(422);
  expect((await invite(json("POST", tenantsUrl(id), { fullName: "Alice Martin", email: "pas-un-email" }))).status).toBe(422);
  expect((await invite(json("POST", tenantsUrl(id), "texte"))).status).toBe(422);
  expect((await invite(json("POST", tenantsUrl(id), { fullName: "Alice Martin", email: "alice@exemple.test" }))).status).toBe(200);
  expect((await invite(json("POST", tenantsUrl(id), { fullName: "Alice M", email: "ALICE@exemple.test" }))).status).toBe(409);
  expect(await db.leaseTenant.count({ where: { leaseId: id } })).toBe(1);
});

test("bail CHAMBRES : un deuxième locataire est refusé (409)", async () => {
  const a = await makeAccount("a");
  const p = await db.property.create({ data: { accountId: a.accountId, label: "Coloc", address: "", rentalMode: "CHAMBRES" } });
  const unit = await db.unit.create({ data: { propertyId: p.id, label: "Chambre 1" } });
  const { id } = await (await newLease(a.owner, p.id, { unitId: unit.id })).json();
  expect((await invite(json("POST", tenantsUrl(id), { fullName: "Alice Martin", email: "alice@exemple.test" }))).status).toBe(200);
  const r = await invite(json("POST", tenantsUrl(id), { fullName: "Bob Durand", email: "bob@exemple.test" }));
  expect(r.status).toBe(409);
  expect((await r.json()).error).toBe("Une chambre se loue à un seul locataire");
});

test("inviter efface les signatures du bail ; bail signé → 409", async () => {
  const a = await setup();
  const { id } = await (await newLease(a.owner, a.propertyId)).json();
  await db.signature.create({ data: { docType: "LEASE", docId: id, role: "OWNER", signerName: "B", mention: "Lu et approuvé", imagePng: "x", ip: "i", userAgent: "u", contentHash: "h" } });
  expect((await invite(json("POST", tenantsUrl(id), { fullName: "Alice Martin", email: "alice@exemple.test" }))).status).toBe(200);
  expect(await db.signature.count({ where: { docId: id } })).toBe(0);
  await db.lease.update({ where: { id }, data: { lockedAt: new Date() } });
  expect((await invite(json("POST", tenantsUrl(id), { fullName: "Bob Durand", email: "bob@exemple.test" }))).status).toBe(409);
});

test("inviter l'email vérifié d'un locataire d'un autre compte le rattache sans toucher à son compte", async () => {
  const a = await setup();
  const b = await makeAccount("b");
  const { id } = await (await newLease(a.owner, a.propertyId)).json();
  const res = await invite(json("POST", tenantsUrl(id), { fullName: "Locataire B", email: b.tenant.email!.toUpperCase() }));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ userId: b.tenant.id, username: null, password: null, existing: true });
  expect((await db.user.findUniqueOrThrow({ where: { id: b.tenant.id } })).passwordHash).toBe(b.tenant.passwordHash);
  as(b.tenant);
  const { leases } = await (await myLeases()).json();
  expect(leases.map((l: { id: string }) => l.id).sort()).toEqual([b.lease.id, id].sort());
  // un email non vérifié ne rattache pas : nouveau compte
  await db.user.update({ where: { id: a.tenant.id }, data: { emailVerifiedAt: null } });
  as(a.owner);
  const r2 = await (await invite(json("POST", tenantsUrl(id), { fullName: "Locataire A", email: a.tenant.email! }))).json();
  expect(r2.existing).toBe(false);
  expect(r2.userId).not.toBe(a.tenant.id);
});

test("removeTenant : 409 si signé ; supprime le compte seulement s'il n'a pas d'autre bail", async () => {
  const a = await setup();
  const b = await makeAccount("b");
  const { id } = await (await newLease(a.owner, a.propertyId)).json();
  const alice = await (await invite(json("POST", tenantsUrl(id), { fullName: "Alice Martin", email: "alice@exemple.test" }))).json();
  await invite(json("POST", tenantsUrl(id), { fullName: "Locataire B", email: b.tenant.email! }));
  await db.signature.create({ data: { docType: "LEASE", docId: id, role: "OWNER", signerName: "B", mention: "Lu et approuvé", imagePng: "x", ip: "i", userAgent: "u", contentHash: "h" } });

  expect((await remove(json("DELETE", tenantsUrl(id), { userId: b.tenant.id }))).status).toBe(200);
  expect(await db.user.findUnique({ where: { id: b.tenant.id } })).not.toBeNull();
  expect(await db.leaseTenant.count({ where: { userId: b.tenant.id } })).toBe(1);
  expect(await db.signature.count({ where: { docId: id } })).toBe(0);
  expect(((await db.lease.findUniqueOrThrow({ where: { id } })).conditions as Record<string, string>).tenantName).toBe("Alice Martin");

  await db.lease.update({ where: { id }, data: { lockedAt: new Date() } });
  expect((await remove(json("DELETE", tenantsUrl(id), { userId: alice.userId }))).status).toBe(409);
  await expect(removeTenant(await viewOf(id), alice.userId)).rejects.toMatchObject({ status: 409 });
  await db.lease.update({ where: { id }, data: { lockedAt: null } });
  expect((await remove(json("DELETE", tenantsUrl(id), { userId: alice.userId }))).status).toBe(200);
  expect(await db.user.findUnique({ where: { id: alice.userId } })).toBeNull();
  expect(await db.lease.count({ where: { id } })).toBe(1);
  expect((await remove(json("DELETE", tenantsUrl(id), { userId: alice.userId }))).status).toBe(404);
});

test("resetTenantPassword : nouveau mot de passe provisoire, 404 hors bail, 409 si signé", async () => {
  const a = await setup();
  const b = await makeAccount("b");
  const { id } = await (await newLease(a.owner, a.propertyId)).json();
  const alice = await (await invite(json("POST", tenantsUrl(id), { fullName: "Alice Martin", email: "alice@exemple.test" }))).json();
  await db.user.update({ where: { id: alice.userId }, data: { mustChangePassword: false } });
  const res = await reset(json("POST", `http://x/api/lease/tenants/reset?lease=${id}`, { userId: alice.userId }));
  expect(res.status).toBe(200);
  const r = await res.json();
  expect(r.username).toBe(alice.username);
  expect(r.password).toHaveLength(12);
  expect(await verifyCredentials(alice.username, alice.password)).toBeNull();
  const u = await verifyCredentials(r.username, r.password);
  expect(u?.mustChangePassword).toBe(true);
  expect((await reset(json("POST", `http://x/api/lease/tenants/reset?lease=${id}`, { userId: b.tenant.id }))).status).toBe(404);
  await expect(resetTenantPassword(await viewOf(id), b.tenant.id)).rejects.toMatchObject({ status: 404 });
  await db.lease.update({ where: { id }, data: { lockedAt: new Date() } });
  expect((await reset(json("POST", `http://x/api/lease/tenants/reset?lease=${id}`, { userId: alice.userId }))).status).toBe(409);
  expect(await db.user.count({ where: { id: alice.userId } })).toBe(1);
});

test("isolation : le bailleur B reçoit 404 sur les locataires du bail de A", async () => {
  const a = await setup();
  const b = await makeAccount("b");
  as(b.owner);
  expect((await invite(json("POST", tenantsUrl(a.lease.id), { fullName: "Pirate", email: "pirate@exemple.test" }))).status).toBe(404);
  expect((await listTenants(new Request(tenantsUrl(a.lease.id)))).status).toBe(404);
  expect((await remove(json("DELETE", tenantsUrl(a.lease.id), { userId: a.tenant.id }))).status).toBe(404);
  expect((await reset(json("POST", `http://x/api/lease/tenants/reset?lease=${a.lease.id}`, { userId: a.tenant.id }))).status).toBe(404);
  expect(await db.leaseTenant.count({ where: { leaseId: a.lease.id } })).toBe(1);
  expect((await db.user.findUniqueOrThrow({ where: { id: a.tenant.id } })).passwordHash).toBe(a.tenant.passwordHash);
  // un locataire n'y a pas accès
  as(a.tenant);
  expect((await listTenants(new Request(tenantsUrl(a.lease.id)))).status).toBe(403);
});

test("bail repris (tenantFields non vide) : un seul locataire, ses champs sont ceux du bail", async () => {
  const a = await makeAccount("a");
  const tenantFields = { tenantEmail: "repris@exemple.test", tenantPhone: "0700000000" };
  await db.lease.update({ where: { id: a.lease.id }, data: { tenantFields } });
  const view = await getLease(a.owner, a.lease.id);
  expect(view.tenants).toHaveLength(1);
  expect(view.tenants[0]).toEqual({ userId: a.tenant.id, name: "Locataire a", fields: tenantFields, position: 0 });
  expect((await viewOf(a.lease.id)).tenants).toEqual(view.tenants);
});

test("inviteTenant crée un mot de passe vérifiable et un identifiant unique", async () => {
  const a = await setup();
  const r = await inviteTenant(await viewOf(a.lease.id), { fullName: "Alice Martin", email: "alice@exemple.test" });
  const u = await db.user.findUniqueOrThrow({ where: { id: r.userId } });
  expect(await bcrypt.compare(r.password!, u.passwordHash)).toBe(true);
  expect(u.username).toBe(r.username);
});

test("resetTenantPassword refuse un locataire rattaché à un bail d'un autre compte (409)", async () => {
  const a = await setup();
  const b = await makeAccount("b");
  const { id } = await (await newLease(a.owner, a.propertyId)).json();
  await invite(json("POST", tenantsUrl(id), { fullName: "Locataire B", email: b.tenant.email! }));
  expect((await reset(json("POST", `http://x/api/lease/tenants/reset?lease=${id}`, { userId: b.tenant.id }))).status).toBe(409);
  expect((await db.user.findUniqueOrThrow({ where: { id: b.tenant.id } })).passwordHash).toBe(b.tenant.passwordHash);
});

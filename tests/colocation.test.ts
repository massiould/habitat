import { beforeEach, expect, test, vi } from "vitest";
import { createHash } from "node:crypto";
import pdf from "pdf-parse";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";
import { as, makeAccount, viewOf } from "./fixtures";
import example from "../private/seed.example.json";
import { seed } from "../scripts/seed";
import type { MailInput } from "@/lib/mail";

const { store, mails, stamped } = vi.hoisted(() => ({
  store: new Map<string, Uint8Array>(),
  mails: [] as MailInput[],
  stamped: [] as string[][],
}));
vi.mock("@/lib/session", async () => {
  const { session } = await import("./session-state");
  return { getSession: async () => session };
});
// stockage et emails en mémoire
vi.mock("@/lib/r2", async (orig) => ({
  ...(await orig<typeof import("@/lib/r2")>()),
  putObject: async (k: string, b: Uint8Array | Buffer) => void store.set(k, new Uint8Array(b)),
  getObject: async (k: string) => Buffer.from(store.get(k) ?? new Uint8Array()),
}));
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), sendMail: async (m: MailInput) => void mails.push(m) }));
vi.mock("@/lib/pdf/merge", async (orig) => {
  const m = await orig<typeof import("@/lib/pdf/merge")>();
  return { ...m, stampInitials: async (b: Uint8Array, ini: string[], o?: { makeRoomFromPage?: number }) => (stamped.push(ini), m.stampInitials(b, ini, o)) };
});

import { POST as createLease } from "@/app/api/properties/[id]/leases/route";
import { GET as getLeaseRoute } from "@/app/api/lease/route";
import { PATCH as patchFields } from "@/app/api/lease/fields/route";
import { PATCH as patchConditions } from "@/app/api/lease/conditions/route";
import { POST as signLease } from "@/app/api/lease/sign/route";
import { POST as ownerSignEdl } from "@/app/api/inventory/sign/route";
import { POST as tenantSignEdl } from "@/app/api/inventory/tenant-sign/route";
import { POST as remind } from "@/app/api/inventory/remind/route";
import { inviteTenant } from "@/lib/auth";
import { leaseContent } from "@/lib/lease/store";
import { leaseSections, type LeaseConditions } from "@/lib/lease/template";
import { allSigned } from "@/lib/signing";
import { issueReceipt } from "@/lib/receipt/issue";
import { STARTER_STRUCTURE } from "@/lib/inventory/template";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const OWNER_FIELDS = { ownerStreet: "1 rue Fictive", ownerEmail: "bailleur@exemple.test", ownerPhone: "0600000000", startDate: "2026-12-01", iban: "FR76 TEST", visaNumber: "V000", heating: "collectif", noiseZone: "n'est pas", pastDisaster: "n'a pas subi", signPlace: "Testville", signDate: "2026-12-01" };
const TENANT_FIELDS = { tenantBirth: "01/01/2000 à Testville", tenantAddress: "2 rue Fictive", tenantPhone: "0700000000" };
const SOLIDARITY = "Les colocataires sont tenus solidairement et indivisiblement au paiement du loyer et des charges, dans les limites prévues par l'article 8-1 de la loi n° 89-462.";

const json = (method: string, url: string, body?: unknown) =>
  new Request(url, { method, headers: { "content-type": "application/json", "x-forwarded-for": "9.9.9.9", "user-agent": "test" }, body: body === undefined ? undefined : JSON.stringify(body) });

beforeEach(async () => {
  await resetDb();
  store.clear();
  mails.length = 0;
  stamped.length = 0;
});

/** Bail ENTIER créé depuis un bien, avec deux colocataires invités (comptes prêts, initiales données). */
async function coloc() {
  const a = await makeAccount("a");
  const propertyId = a.lease.propertyId;
  await db.property.update({
    where: { id: propertyId },
    data: { owner: { ownerName: "Madame Test BAILLEUR", ownerCity: "Testville" }, description: { address: "5 rue du Test, 00000 Testville" }, inventoryTemplate: { ...STARTER_STRUCTURE, rooms: [] } },
  });
  as(a.owner);
  const { id } = await (await createLease(json("POST", "http://x", {}), { params: Promise.resolve({ id: propertyId }) })).json();
  const alice = await inviteTenant({ id }, { fullName: "Alice Martin", email: "alice@exemple.test" });
  const bob = await inviteTenant({ id }, { fullName: "Bob Durand", email: "bob@exemple.test" });
  for (const t of [alice, bob])
    await db.user.update({ where: { id: t.userId }, data: { mustChangePassword: false, emailVerifiedAt: new Date(), initialsPng: PNG } });
  await db.user.update({ where: { id: a.owner.id }, data: { initialsPng: PNG } });
  const users = {
    owner: await db.user.findUniqueOrThrow({ where: { id: a.owner.id } }),
    alice: await db.user.findUniqueOrThrow({ where: { id: alice.userId } }),
    bob: await db.user.findUniqueOrThrow({ where: { id: bob.userId } }),
  };
  return { id, ...users, passwords: { alice: alice.password!, bob: bob.password! } };
}

/** Champs du bailleur et des deux colocataires complets. */
async function fill(id: string) {
  await db.lease.update({ where: { id }, data: { ownerFields: OWNER_FIELDS } });
  for (const t of await db.leaseTenant.findMany({ where: { leaseId: id } }))
    await db.leaseTenant.update({ where: { leaseId_userId: { leaseId: id, userId: t.userId } }, data: { fields: { ...(t.fields as object), ...TENANT_FIELDS } } });
}

const url = (path: string, id: string) => `http://x${path}?lease=${id}`;
const sign = (id: string) => signLease(json("POST", url("/api/lease/sign", id), { signerName: "X", mention: "Lu et approuvé", imagePng: PNG }));

test("chaque colocataire remplit ses propres champs ; le bailleur voit les manques de chacun", async () => {
  const c = await coloc();
  as(c.alice);
  expect((await patchFields(json("PATCH", url("/api/lease/fields", c.id), { key: "tenantPhone", value: "0711111111" }))).status).toBe(200);
  as(c.bob);
  expect((await patchFields(json("PATCH", url("/api/lease/fields", c.id), { key: "tenantBirth", value: "02/02/2002" }))).status).toBe(200);
  const rows = await db.leaseTenant.findMany({ where: { leaseId: c.id }, orderBy: { position: "asc" } });
  expect(rows.map((r) => r.fields)).toEqual([
    { tenantEmail: "alice@exemple.test", tenantPhone: "0711111111" },
    { tenantEmail: "bob@exemple.test", tenantBirth: "02/02/2002" },
  ]);
  expect((await db.lease.findUniqueOrThrow({ where: { id: c.id } })).tenantFields).toEqual({});
  // le locataire ne voit que ses champs
  const mine = await (await getLeaseRoute(new Request(url("/api/lease", c.id)))).json();
  expect(mine.fields.tenantBirth).toBe("02/02/2002");
  expect(mine.fields.tenantPhone).toBeUndefined();
  expect(mine.missing.TENANT).toEqual(["Adresse actuelle", "Téléphone"]);
  as(c.owner);
  const d = await (await getLeaseRoute(new Request(url("/api/lease", c.id)))).json();
  expect(d.missing.TENANTS).toEqual([
    { name: "Alice Martin", fields: ["Date et lieu de naissance", "Adresse actuelle"] },
    { name: "Bob Durand", fields: ["Adresse actuelle", "Téléphone"] },
  ]);
  expect(d.tenants.map((t: { name: string }) => t.name)).toEqual(["Alice Martin", "Bob Durand"]);
  expect(d.tenantAccount).toBeUndefined();
});

test("le bail n'est verrouillé qu'après les signatures et initiales de tous ; une re-signature remplace", async () => {
  const c = await coloc();
  await fill(c.id);
  as(c.owner);
  expect((await sign(c.id)).status).toBe(200);
  as(c.alice);
  expect((await sign(c.id)).status).toBe(200);
  expect((await sign(c.id)).status).toBe(200);
  expect((await db.lease.findUniqueOrThrow({ where: { id: c.id } })).lockedAt).toBeNull();
  expect(await db.signature.count({ where: { docType: "LEASE", docId: c.id } })).toBe(2);
  // Bob signe sans initiales : on attend les siennes
  await db.user.update({ where: { id: c.bob.id }, data: { initialsPng: null } });
  as({ ...c.bob, initialsPng: null });
  const r = await signLease(json("POST", url("/api/lease/sign", c.id), { signerName: "Bob", mention: "Lu et approuvé", imagePng: PNG, initialsPng: PNG }));
  expect(r.status).toBe(200);
  const sigs = await db.signature.findMany({ where: { docType: "LEASE", docId: c.id } });
  expect(sigs).toHaveLength(3);
  expect(sigs.filter((s) => s.role === "TENANT").map((s) => s.userId).sort()).toEqual([c.alice.id, c.bob.id].sort());
  expect(sigs.find((s) => s.role === "OWNER")!.userId).toBeNull();
  const l = await db.lease.findUniqueOrThrow({ where: { id: c.id } });
  expect(l.lockedAt).not.toBeNull();
  expect(stamped.at(-1)).toHaveLength(3);
  // un email par partie : le bailleur et chaque colocataire
  expect(mails.map((m) => m.to[0]).sort()).toEqual(["alice@exemple.test", "bailleur@exemple.test", "bob@exemple.test"]);
  // le contenu signé nomme chaque colocataire
  const content = leaseContent(await viewOf(c.id)) as { tenants: { name: string }[]; solidarity: boolean };
  expect(content.tenants.map((t) => t.name)).toEqual(["Alice Martin", "Bob Durand"]);
  expect(content.solidarity).toBe(false);
  const text = (await pdf(Buffer.from(store.get(l.pdfKey!)!))).text;
  expect(text).toContain("Locataire 2");
});

test("solidarité : modifiable par le bailleur, efface les signatures", async () => {
  const c = await coloc();
  await fill(c.id);
  as(c.owner);
  await sign(c.id);
  expect((await patchConditions(json("PATCH", url("/api/lease/conditions", c.id), { solidarity: "non" }))).status).toBe(422);
  expect((await patchConditions(json("PATCH", url("/api/lease/conditions", c.id), { solidarity: true }))).status).toBe(200);
  expect((await db.lease.findUniqueOrThrow({ where: { id: c.id } })).solidarity).toBe(true);
  expect(await db.signature.count({ where: { docId: c.id } })).toBe(0);
});

test("leaseSections : un tableau par colocataire supplémentaire et la clause de colocation", () => {
  const c = example.conditions as LeaseConditions;
  const tenants = [
    { userId: "u1", name: "Alice Martin", fields: { tenantBirth: "01/01/2000" }, position: 1 },
    { userId: "u2", name: "Bob Durand", fields: { tenantBirth: "02/02/2002" }, position: 2 },
  ];
  const text = JSON.stringify(leaseSections(c, OWNER_FIELDS, tenants, { solidarity: true }));
  expect(text).toContain("Locataire 2");
  expect(text).toContain("02/02/2002");
  expect(text).toContain("Le présent bail est conclu avec plusieurs locataires (colocation à bail unique).");
  expect(text).toContain(SOLIDARITY);
  const free = JSON.stringify(leaseSections(c, OWNER_FIELDS, tenants, { solidarity: false }));
  expect(free).toContain("Les colocataires ne sont pas tenus solidairement.");
  expect(free).not.toContain(SOLIDARITY);
});

test("non-régression : le bail à un seul locataire garde exactement le même texte", () => {
  const c = example.conditions as LeaseConditions;
  const tenant = { tenantBirth: "01/01/2000 à Testville", tenantAddress: "2 rue Fictive", tenantEmail: "loc@exemple.test", tenantPhone: "0700000000" };
  const hash = (owner: Record<string, string>, fields: Record<string, string>) =>
    createHash("sha256")
      .update(JSON.stringify(leaseSections(c, owner, [{ userId: null, name: c.tenantName, fields, position: 0 }], { solidarity: true })))
      .digest("hex");
  // empreintes du rendu d'avant la colocation (leaseSections(c, f))
  expect(hash({}, {})).toBe("1859f36b5317f32b9e2938fba4c07fbef9512b0a32eb4047989ceb469432b85a");
  expect(hash(OWNER_FIELDS, tenant)).toBe("89dc195cafa2929fb6e0d12d36b0cdd89d3b0878a0ee504dd5f9971610ca5607");
});

test("quittance d'une colocation : les deux noms, un envoi à chaque colocataire", async () => {
  const c = await coloc();
  await fill(c.id);
  const l = await db.lease.findUniqueOrThrow({ where: { id: c.id } });
  await db.lease.update({ where: { id: c.id }, data: { lockedAt: new Date(), conditions: { ...(l.conditions as object), rent: "500,00", charges: "20,00" } } });
  const { receipt, emailError } = await issueReceipt(await viewOf(c.id), { period: "2026-11", paidOn: "2026-11-05" });
  expect(emailError).toBeUndefined();
  const text = (await pdf(Buffer.from(store.get(receipt.pdfKey!)!))).text.replace(/\s+/g, " ");
  expect(text).toContain("Alice Martin et Bob Durand");
  expect(receipt.emailedTo).toBe("alice@exemple.test, bob@exemple.test");
  expect(mails.at(-1)!.to).toEqual(["alice@exemple.test", "bob@exemple.test"]);
});

test("état des lieux : finalisé seulement après la signature des deux colocataires ; rappel aux non-signataires", async () => {
  const c = await coloc();
  await fill(c.id);
  const inv = await db.inventory.findFirstOrThrow({ where: { leaseId: c.id } });
  await db.inventory.update({ where: { id: inv.id }, data: { values: { ...(inv.values as object), "ident.datetime": "2026-12-01T10:00", "sign.entree.place": "Testville" } } });
  as(c.owner);
  const edl = (path: string, body: unknown) => json("POST", url(path, c.id), body);
  expect((await ownerSignEdl(edl("/api/inventory/sign", { role: "OWNER", signerName: "Test BAILLEUR", mention: "Certifié exact", imagePng: PNG }))).status).toBe(200);
  // sur place : le locataire qui signe doit être désigné quand ils sont plusieurs
  const noTenant = await ownerSignEdl(edl("/api/inventory/sign", { role: "TENANT", signerName: "Alice", mention: "Certifié exact", imagePng: PNG, tenantPassword: c.passwords.alice }));
  expect(noTenant.status).toBe(422);
  expect((await noTenant.json()).error).toBe("Choisissez le locataire qui signe");
  // le mot de passe vérifié est celui du locataire désigné
  const wrongPw = await ownerSignEdl(edl("/api/inventory/sign", { role: "TENANT", tenantUserId: c.alice.id, signerName: "Alice", mention: "Certifié exact", imagePng: PNG, tenantPassword: c.passwords.bob }));
  expect(wrongPw.status).toBe(401);
  expect((await ownerSignEdl(edl("/api/inventory/sign", { role: "TENANT", tenantUserId: c.alice.id, signerName: "Alice", mention: "Certifié exact", imagePng: PNG, tenantPassword: c.passwords.alice }))).status).toBe(200);
  expect((await db.inventory.findUniqueOrThrow({ where: { id: inv.id } })).entreeLockedAt).toBeNull();
  // rappel : seulement à Bob
  const r = await remind(edl("/api/inventory/remind", {}));
  expect(r.status).toBe(200);
  expect(mails.map((m) => m.to)).toEqual([["bob@exemple.test"]]);
  mails.length = 0;
  as(c.bob);
  expect((await tenantSignEdl(edl("/api/inventory/tenant-sign", { signerName: "Bob", mention: "Certifié exact", imagePng: PNG }))).status).toBe(200);
  const done = await db.inventory.findUniqueOrThrow({ where: { id: inv.id } });
  expect(done.entreeLockedAt).not.toBeNull();
  expect(stamped.at(-1)).toHaveLength(3);
  const sigs = await db.signature.findMany({ where: { docType: "INVENTORY", docId: inv.id, role: "TENANT" } });
  expect(sigs.map((s) => s.userId).sort()).toEqual([c.alice.id, c.bob.id].sort());
  expect(mails.map((m) => m.to[0]).sort()).toEqual(["alice@exemple.test", "bailleur@exemple.test", "bob@exemple.test"]);
});

test("bail repris : la signature TENANT existante (userId null) compte, et le contenu signé garde sa forme", async () => {
  const lease = await seed(example);
  const tenantFields = { tenantEmail: "repris@exemple.test", tenantPhone: "0700000000" };
  await db.lease.update({ where: { id: lease.id }, data: { tenantFields, ownerFields: { ownerEmail: "b@exemple.test" } } });
  const t = await db.user.create({ data: { username: "repris", passwordHash: "x", role: "TENANT" } });
  await db.leaseTenant.create({ data: { leaseId: lease.id, userId: t.id } });
  for (const role of ["OWNER", "TENANT"] as const)
    await db.signature.create({ data: { docType: "LEASE", docId: lease.id, role, signerName: role, mention: "Lu et approuvé", imagePng: PNG, ip: "i", userAgent: "u", contentHash: "h" } });
  const view = await viewOf(lease.id);
  expect(await allSigned("LEASE", lease.id, view.tenants.map((x) => x.userId))).toBe(true);
  expect(Object.keys(leaseContent(view)).sort()).toEqual(["conditions", "ownerFields", "tenantFields"]);
  expect(leaseContent(view).tenantFields).toEqual(tenantFields);
  // une colocation n'accepte pas une signature sans locataire désigné
  expect(await allSigned("LEASE", lease.id, ["u1", "u2"])).toBe(false);
});

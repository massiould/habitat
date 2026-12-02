import { beforeEach, expect, test, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";
import example from "../private/seed.example.json";
import { seed } from "../scripts/seed";
import { as, linkOwner, makeAccount, viewOf } from "./fixtures";
import { checkStructure, slugKey, STARTER_STRUCTURE, INVENTORY_STRUCTURE } from "@/lib/inventory/template";
import { addAnnex } from "@/lib/property-docs";
import { finalizeLease } from "@/lib/lease/finalize";
import type { MailInput } from "@/lib/mail";

vi.mock("@/lib/session", async () => {
  const { session } = await import("./session-state");
  return { getSession: async () => session };
});

import { PUT as putTemplate } from "@/app/api/properties/[id]/inventory-template/route";
import { GET as listAnnexes, POST as postAnnex, DELETE as deleteAnnex } from "@/app/api/properties/[id]/annexes/route";
import { GET as download } from "@/app/api/annexes/[id]/download/route";

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const json = (method: string, body: unknown) =>
  new Request("http://x/api", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const PDF = new TextEncoder().encode("%PDF-1.4\n%fake");
const upload = (file: Uint8Array, title = "Notice") => {
  const f = new FormData();
  f.set("title", title);
  f.set("file", new File([new Uint8Array(file)], "a.pdf", { type: "application/pdf" }));
  return new Request("http://x/api", { method: "POST", body: f });
};
const propertyOf = async (leaseId: string) => (await db.lease.findUniqueOrThrow({ where: { id: leaseId } })).propertyId;

function fakeDeps() {
  const store = new Map<string, Uint8Array>();
  return {
    store,
    deps: {
      putObject: vi.fn(async (k: string, b: Uint8Array | Buffer) => void store.set(k, new Uint8Array(b))),
      getObject: vi.fn(async (k: string) => Buffer.from(store.get(k)!)),
      sendMail: vi.fn(async (_m: MailInput) => {}),
    },
  };
}

beforeEach(resetDb);

const room = (key: string, n = 1) => ({ key, title: `Pièce ${key}`, elements: Array.from({ length: n }, (_, i) => `Élément ${i}`) });
const valid = () => ({ meters: ["Eau"], keys: ["Clé"], rooms: [room("a"), room("b")], furniture: [{ key: "lit", room: "Pièce a", label: "Lit", mandatory: true }] });

test("checkStructure accepte une structure valide et le modèle de départ", () => {
  expect(checkStructure(valid()).rooms).toHaveLength(2);
  expect(() => checkStructure(STARTER_STRUCTURE)).not.toThrow();
  expect(() => checkStructure(INVENTORY_STRUCTURE)).not.toThrow();
});

test("checkStructure refuse clés en double, pièce sans élément, 31 pièces (422)", () => {
  const status = (s: unknown) => {
    try {
      checkStructure(s);
    } catch (e) {
      return (e as { status: number }).status;
    }
  };
  expect(status({ ...valid(), rooms: [room("a"), room("a")] })).toBe(422);
  expect(status({ ...valid(), rooms: [{ key: "a", title: "A", elements: [] }] })).toBe(422);
  expect(status({ ...valid(), rooms: Array.from({ length: 31 }, (_, i) => room(`p${i}`)) })).toBe(422);
  expect(status({ ...valid(), rooms: [room("A!")] })).toBe(422);
  expect(status({ ...valid(), rooms: [{ key: "a", title: " ", elements: ["x"] }] })).toBe(422);
  expect(status({ ...valid(), rooms: [room("a", 41)] })).toBe(422);
  expect(status({ ...valid(), meters: Array(21).fill("x") })).toBe(422);
  expect(status({ ...valid(), furniture: [valid().furniture[0], valid().furniture[0]] })).toBe(422);
  expect(status({ ...valid(), rooms: [room("a", 1)].concat(Array(30).fill(0).map((_, i) => room(`z${i}`))) })).toBe(422);
  expect(status(null)).toBe(422);
});

test("slugKey donne une clé unique par suffixe", () => {
  const taken = new Set<string>();
  expect(slugKey("Salle de bain", taken)).toBe("salle-de-bain");
  expect(slugKey("Salle de bain", taken)).toBe("salle-de-bain-2");
  expect(slugKey("Séjour — grand", taken)).toBe("sejour-grand");
  expect(slugKey("!!!", taken)).toBe("piece");
});

test("PUT enregistre la structure sans toucher à un état des lieux existant", async () => {
  const a = await makeAccount("a");
  const pid = await propertyOf(a.lease.id);
  as(a.owner);
  expect((await putTemplate(json("PUT", { structure: valid() }), ctx(pid))).status).toBe(200);
  expect((await db.property.findUniqueOrThrow({ where: { id: pid } })).inventoryTemplate).toEqual(valid());
  const inv = await db.inventory.findUniqueOrThrow({ where: { id: a.inventory.id } });
  expect(inv.structure).toEqual(INVENTORY_STRUCTURE);
  expect((await putTemplate(json("PUT", { structure: { ...valid(), rooms: [] } }), ctx(pid))).status).toBe(422);
});

test("PUT {unitId, rooms} enregistre les pièces de la chambre", async () => {
  const a = await makeAccount("a");
  const pid = await propertyOf(a.lease.id);
  const unit = await db.unit.create({ data: { propertyId: pid, label: "C1" } });
  as(a.owner);
  expect((await putTemplate(json("PUT", { unitId: unit.id, rooms: [room("ch")] }), ctx(pid))).status).toBe(200);
  expect((await db.unit.findUniqueOrThrow({ where: { id: unit.id } })).rooms).toEqual([room("ch")]);
  expect((await putTemplate(json("PUT", { unitId: unit.id, rooms: [room("x"), room("x")] }), ctx(pid))).status).toBe(422);
  expect((await putTemplate(json("PUT", { unitId: "nope", rooms: [room("ch")] }), ctx(pid))).status).toBe(404);
});

test("le bailleur B reçoit 404 sur le modèle, les annexes et le téléchargement du bien de A", async () => {
  const a = await makeAccount("a");
  const b = await makeAccount("b");
  const pid = await propertyOf(a.lease.id);
  const annex = await db.annex.create({ data: { title: "N", position: 1, r2Key: `accounts/${a.accountId}/properties/${pid}/annexes/k.pdf`, propertyId: pid } });
  as(b.owner);
  expect((await putTemplate(json("PUT", { structure: valid() }), ctx(pid))).status).toBe(404);
  expect((await postAnnex(upload(PDF), ctx(pid))).status).toBe(404);
  expect((await listAnnexes(json("GET", undefined), ctx(pid))).status).toBe(404);
  expect((await deleteAnnex(json("DELETE", { id: annex.id }), ctx(pid))).status).toBe(404);
  expect((await download(json("GET", undefined), ctx(annex.id))).status).toBe(404);
  expect(await db.annex.count()).toBe(1);
  expect((await db.property.findUniqueOrThrow({ where: { id: pid } })).inventoryTemplate).toBeNull();
  as(a.owner);
  expect((await download(json("GET", undefined), ctx(annex.id))).status).toBe(302);
  as(a.tenant);
  expect((await postAnnex(upload(PDF), ctx(pid))).status).toBe(403);
});

test("un upload qui n'est pas un PDF, trop lourd ou sans titre → 422", async () => {
  const a = await makeAccount("a");
  const pid = await propertyOf(a.lease.id);
  const f = fakeDeps();
  const actor = { id: a.owner.id, role: a.owner.role };
  await expect(addAnnex(actor, pid, { title: "X", bytes: new TextEncoder().encode("hello") }, f.deps)).rejects.toMatchObject({ status: 422 });
  await expect(addAnnex(actor, pid, { title: " ", bytes: PDF }, f.deps)).rejects.toMatchObject({ status: 422 });
  const big = new Uint8Array(10 * 1024 * 1024 + 1);
  big.set(PDF);
  await expect(addAnnex(actor, pid, { title: "X", bytes: big }, f.deps)).rejects.toMatchObject({ status: 422 });
  expect(f.deps.putObject).not.toHaveBeenCalled();
  as(a.owner);
  expect((await postAnnex(upload(new TextEncoder().encode("pas un pdf")), ctx(pid))).status).toBe(422);
});

test("l'upload d'un PDF stocke une clé sous le compte, avec la position suivante", async () => {
  const a = await makeAccount("a");
  const pid = await propertyOf(a.lease.id);
  const f = fakeDeps();
  const actor = { id: a.owner.id, role: a.owner.role };
  const one = await addAnnex(actor, pid, { title: "Notice", bytes: PDF }, f.deps);
  const two = await addAnnex(actor, pid, { title: "DPE", bytes: PDF }, f.deps);
  const rows = await db.annex.findMany({ where: { propertyId: pid }, orderBy: { position: "asc" } });
  expect(rows.map((r) => [r.id, r.title, r.position])).toEqual([[one.id, "Notice", 1], [two.id, "DPE", 2]]);
  expect(rows[0].r2Key).toMatch(new RegExp(`^accounts/${a.accountId}/properties/${pid}/annexes/.+\\.pdf$`));
  expect(f.store.has(rows[0].r2Key)).toBe(true);
  as(a.owner);
  const list = await (await listAnnexes(json("GET", undefined), ctx(pid))).json();
  expect(list.annexes).toEqual([{ id: one.id, title: "Notice", position: 1 }, { id: two.id, title: "DPE", position: 2 }]);
});

test("supprimer une annexe : le bail créé ensuite n'en hérite plus, l'objet R2 reste", async () => {
  const lease = await seed(example);
  const owner = await db.user.create({ data: { username: "bailleur-docs", passwordHash: "x", role: "OWNER" } });
  await linkOwner(owner.id);
  await db.lease.update({ where: { id: lease.id }, data: { tenantFields: { tenantEmail: "loc@x.fr" }, ownerFields: { ownerEmail: "proprio@x.fr" } } });
  for (const role of ["OWNER", "TENANT"] as const)
    await db.signature.create({ data: { docType: "LEASE", docId: lease.id, role, signerName: role, mention: "m", imagePng: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", ip: "i", userAgent: "u", contentHash: "h" } });
  const keep = new Uint8Array(await (await PDFDocument.create().then((d) => (d.addPage(), d))).save());
  const f = fakeDeps();
  const actor = { id: owner.id, role: owner.role };
  const { id } = await addAnnex(actor, lease.propertyId, { title: "Notice", bytes: keep }, f.deps);
  const key = (await db.annex.findUniqueOrThrow({ where: { id } })).r2Key;
  as(owner);
  // témoin : tant que l'annexe est rattachée au bien, finalizeLease la relit
  const control = fakeDeps();
  control.store.set(key, keep);
  await finalizeLease(await viewOf(lease.id), control.deps);
  expect(control.deps.getObject).toHaveBeenCalledWith(key);
  await db.lease.update({ where: { id: lease.id }, data: { lockedAt: null, pdfKey: null } });
  expect((await deleteAnnex(json("DELETE", { id }), ctx(lease.propertyId))).status).toBe(200);
  expect(await db.annex.count({ where: { id } })).toBe(0);
  expect(f.store.has(key)).toBe(true);
  await finalizeLease(await viewOf(lease.id), f.deps);
  expect(f.deps.getObject).not.toHaveBeenCalledWith(key);
});

test("un corps vide ou null renvoie 422 sur les chambres et les annexes", async () => {
  const a = await makeAccount("a");
  const pid = await propertyOf(a.lease.id);
  as(a.owner);
  const raw = (method: string, b: string) => new Request("http://x/api", { method, body: b || undefined });
  const units = await import("@/app/api/properties/[id]/units/route");
  for (const m of ["null", ""]) {
    expect((await deleteAnnex(raw("DELETE", m), ctx(pid))).status).toBe(422);
    expect((await units.DELETE(raw("DELETE", m), ctx(pid))).status).toBe(422);
    expect((await units.POST(raw("POST", m), ctx(pid))).status).toBe(422);
    expect((await units.PATCH(raw("PATCH", m), ctx(pid))).status).toBe(422);
  }
});

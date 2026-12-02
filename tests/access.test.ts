import { beforeEach, expect, test, vi } from "vitest";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";
import example from "../private/seed.example.json";
import { seed } from "../scripts/seed";
import { ensureOwner } from "@/lib/auth";
import { getLease } from "@/lib/lease/store";
import { getInventory } from "@/lib/inventory/store";
import { makeAccount } from "./fixtures";

vi.mock("@/lib/session", async () => {
  const { session } = await import("./session-state");
  return { getSession: async () => session };
});

const { mails } = vi.hoisted(() => ({ mails: [] as unknown[] }));
vi.mock("@/lib/mail", () => ({ sendMail: async (m: unknown) => void mails.push(m) }));
vi.mock("@/lib/r2", () => ({
  presignPut: async (k: string) => `https://r2/${k}`,
  presignGet: async (k: string) => `https://r2/${k}`,
  putObject: async () => {},
  getObject: async () => Buffer.from(""),
}));

import { GET as receiptDownload } from "@/app/api/receipts/[id]/download/route";
import { POST as receiptEmail } from "@/app/api/receipts/[id]/email/route";
import { GET as receiptsList } from "@/app/api/receipts/route";
import { POST as tenantReset } from "@/app/api/lease/tenants/reset/route";
import { GET as photoGet } from "@/app/api/photos/[id]/route";
import { POST as photoPresign } from "@/app/api/photos/presign/route";
import { POST as photoRegister } from "@/app/api/photos/route";
import { POST as invSign } from "@/app/api/inventory/sign/route";
import { POST as invRemind } from "@/app/api/inventory/remind/route";
import { PATCH as valuesPatch } from "@/app/api/inventory/values/route";
import { issueReceipt } from "@/lib/receipt/issue";
import { partiesInitials } from "@/lib/auth";
import { as } from "./fixtures";

const fakeDeps = () => {
  const store = new Map<string, Uint8Array>();
  return {
    store,
    deps: {
      putObject: async (k: string, b: Uint8Array | Buffer) => void store.set(k, new Uint8Array(b)),
      getObject: async (k: string) => Buffer.from(store.get(k) ?? ""),
      sendMail: async () => {},
    },
  };
};
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const json = (method: string, body: unknown) => new Request("http://x", { method, body: JSON.stringify(body) });

async function signedWithReceipt(x: Awaited<ReturnType<typeof makeAccount>>) {
  await db.lease.update({ where: { id: x.lease.id }, data: { lockedAt: new Date(), tenantFields: { tenantEmail: "loc@x.fr" } } });
  const view = await getLease(x.owner);
  const f = fakeDeps();
  const { receipt } = await issueReceipt(view, { period: "2026-10", paidOn: "2026-10-05" }, f.deps);
  return receipt;
}

const status = (p: Promise<unknown>) => p.then(() => 0, (e: { status?: number }) => e.status);

beforeEach(async () => {
  await resetDb();
  mails.length = 0;
});

test("un bailleur et un locataire n'accèdent qu'à leur propre bail", async () => {
  const a = await makeAccount("A");
  const b = await makeAccount("B");
  expect((await getLease(a.owner)).id).toBe(a.lease.id);
  expect((await getLease(a.tenant)).id).toBe(a.lease.id);
  expect(await status(getLease(a.owner, b.lease.id))).toBe(404);
  expect(await status(getLease(a.tenant, b.lease.id))).toBe(404);
  expect((await getInventory(b.tenant)).id).toBe(b.inventory.id);
  expect((await getLease(a.owner)).accountId).toBe(a.accountId);
});

test("l'identifiant bailleur créé après la migration accède au compte historique", async () => {
  process.env.OWNER_USERNAME = "bailleur-env";
  process.env.OWNER_PASSWORD = "mot-de-passe-env";
  const lease = await seed(example);
  await ensureOwner();
  const owner = await db.user.findUniqueOrThrow({ where: { username: "bailleur-env" } });
  expect((await getLease(owner)).id).toBe(lease.id);
});

test("plusieurs baux accessibles sans identifiant : 409", async () => {
  const a = await makeAccount("A");
  const p2 = await db.property.create({ data: { accountId: a.accountId, label: "Bien 2", address: "2 rue" } });
  await db.lease.create({ data: { conditions: example.conditions, propertyId: p2.id } });
  expect(await status(getLease(a.owner))).toBe(409);
  expect((await getLease(a.owner, a.lease.id)).id).toBe(a.lease.id);
});

test("quittances : accès refusé à celles d'un autre compte", async () => {
  const a = await makeAccount("A");
  const b = await makeAccount("B");
  const ra = await signedWithReceipt(a);
  const rb = await signedWithReceipt(b);
  expect(ra.pdfKey).toMatch(new RegExp(`^accounts/${a.accountId}/receipts/`));

  as(a.tenant);
  const dl = await receiptDownload(new Request("http://x"), ctx(rb.id));
  expect(dl.status).toBe(404);
  expect(dl.headers.get("location")).toBeNull();
  expect((await receiptDownload(new Request("http://x"), ctx(ra.id))).status).toBe(302);

  as(a.owner);
  mails.length = 0;
  expect((await receiptEmail(new Request("http://x", { method: "POST" }), ctx(rb.id))).status).toBe(404);
  expect(mails).toHaveLength(0);

  const list = await (await receiptsList(new Request("http://x"))).json();
  expect(list.receipts.map((r: { id: string }) => r.id)).toEqual([ra.id]);
  as(b.owner);
  const listB = await (await receiptsList(new Request("http://x"))).json();
  expect(listB.receipts.map((r: { id: string }) => r.id)).toEqual([rb.id]);
});

test("accès locataire : bail signé non remplaçable, rien n'est supprimé", async () => {
  const a = await makeAccount("A");
  const b = await makeAccount("B");
  as(a.owner);
  const reset = (userId: string) => tenantReset(new Request("http://x", { method: "POST", body: JSON.stringify({ userId }) }));
  await db.lease.update({ where: { id: a.lease.id }, data: { lockedAt: new Date() } });
  expect((await reset(a.tenant.id)).status).toBe(409);
  expect(await db.user.findUnique({ where: { id: b.tenant.id } })).not.toBeNull();
  expect(await db.user.findUnique({ where: { id: a.tenant.id } })).not.toBeNull();

  await db.lease.update({ where: { id: a.lease.id }, data: { lockedAt: null } });
  expect((await reset(b.tenant.id)).status).toBe(404);
  const res = await reset(a.tenant.id);
  expect(res.status).toBe(200);
  const { username } = await res.json();
  expect(username).toBe(a.tenant.username);
  expect(await db.leaseTenant.findUnique({ where: { leaseId_userId: { leaseId: a.lease.id, userId: a.tenant.id } } })).not.toBeNull();
  expect((await db.user.findUniqueOrThrow({ where: { id: b.tenant.id } })).passwordHash).toBe(b.tenant.passwordHash);
});

test("initiales : seulement celles des parties du bail", async () => {
  const a = await makeAccount("A");
  const b = await makeAccount("B");
  await db.user.update({ where: { id: a.tenant.id }, data: { initialsPng: "data:image/png;base64,AAA" } });
  expect((await partiesInitials(await getLease(b.owner))).TENANTS[0]).toBeNull();
  expect((await partiesInitials(await getLease(a.owner))).TENANTS[0]).toBe("data:image/png;base64,AAA");
});

test("photos : accès refusé à celles d'un autre compte, nouvelles clés rangées par compte", async () => {
  const a = await makeAccount("A");
  const b = await makeAccount("B");
  const pb = await db.photo.create({ data: { inventoryId: b.inventory.id, phase: "ENTREE", sectionKey: "wc", r2Key: `inventories/${b.inventory.id}/ENTREE/wc/b.jpg`, takenAt: new Date() } });
  const pa = await db.photo.create({ data: { inventoryId: a.inventory.id, phase: "ENTREE", sectionKey: "wc", r2Key: `inventories/${a.inventory.id}/ENTREE/wc/old.jpg`, takenAt: new Date() } });

  as(a.tenant);
  const r = await photoGet(new Request("http://x"), ctx(pb.id));
  expect(r.status).toBe(404);
  expect(r.headers.get("location")).toBeNull();
  expect((await photoGet(new Request("http://x"), ctx(pa.id))).status).toBe(302);

  as(a.owner);
  const { key } = await (await photoPresign(json("POST", { inventoryId: a.inventory.id, sectionKey: "wc", phase: "ENTREE" }))).json();
  expect(key.startsWith(`accounts/${a.accountId}/inventories/`)).toBe(true);
  const reg = await photoRegister(json("POST", { key, inventoryId: a.inventory.id, sectionKey: "wc", phase: "ENTREE", takenAt: new Date().toISOString() }));
  expect(reg.status).toBe(200);
  expect(await db.photo.findUnique({ where: { r2Key: key } })).not.toBeNull();
});

test("valeurs de l'état des lieux : seul celui du compte est modifié", async () => {
  const a = await makeAccount("A");
  const b = await makeAccount("B");
  as(b.owner);
  const res = await valuesPatch(json("PATCH", { changes: { "general.obs": "RAS" } }));
  expect(res.status).toBe(200);
  expect(((await db.inventory.findUniqueOrThrow({ where: { id: b.inventory.id } })).values as Record<string, string>)["general.obs"]).toBe("RAS");
  expect(((await db.inventory.findUniqueOrThrow({ where: { id: a.inventory.id } })).values as Record<string, string>)["general.obs"]).toBeUndefined();
});

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

test("signature locataire : le mot de passe d'un autre compte est refusé", async () => {
  const a = await makeAccount("A");
  const b = await makeAccount("B");
  for (const x of [a, b])
    await db.inventory.update({ where: { id: x.inventory.id }, data: { values: { ...(x.inventory.values as object), "ident.datetime": "2026-11-28T09:00", "sign.entree.place": "Toulouse" } } });
  as(b.owner);
  const body = (pw: string) => json("POST", { role: "TENANT", signerName: "M", mention: "Certifié exact", imagePng: PNG, initialsPng: PNG, tenantPassword: pw });
  expect((await invSign(body(a.password))).status).toBe(401);
  expect(await db.signature.count()).toBe(0);
  expect((await invSign(body(b.password))).status).toBe(200);
  expect(await db.signature.count({ where: { docId: b.inventory.id } })).toBe(1);
  expect(await db.signature.count({ where: { docId: a.inventory.id } })).toBe(0);
});

test("relance : le mail ne part que vers le locataire du compte", async () => {
  const a = await makeAccount("A");
  const b = await makeAccount("B");
  as(b.owner);
  expect((await invRemind(new Request("http://x"))).status).toBe(200);
  expect(mails).toHaveLength(1);
  expect((mails[0] as { to: string[] }).to).toEqual([b.tenant.email!.toLowerCase()]);
  mails.length = 0;
  as(a.owner);
  expect((await invRemind(new Request("http://x"))).status).toBe(200);
  expect((mails[0] as { to: string[] }).to).toEqual([a.tenant.email!.toLowerCase()]);
});

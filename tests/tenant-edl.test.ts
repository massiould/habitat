import { beforeEach, describe, expect, test, vi } from "vitest";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";
import example from "../private/seed.example.json";
import { seed } from "../scripts/seed";
import { linkTenant } from "./fixtures";

const { session, fin, mails } = vi.hoisted(() => ({
  session: {} as { userId?: string; role?: "OWNER" | "TENANT" },
  fin: { calls: [] as string[] },
  mails: [] as { to: string[]; subject: string; text: string; html?: string }[],
}));
vi.mock("@/lib/mail", () => ({ sendMail: async (m: (typeof mails)[number]) => void mails.push(m) }));
vi.mock("@/lib/session", () => ({ getSession: async () => Object.assign(session, { save: async () => {} }) }));
vi.mock("@/lib/inventory/finalize", () => ({ finalizeInventory: async (i: { id: string }) => void fin.calls.push(i.id) }));
vi.mock("@/lib/lease/finalize", () => ({ finalizeLease: async () => undefined }));

import { GET as view } from "@/app/api/inventory/view/route";
import { POST as tenantSign } from "@/app/api/inventory/tenant-sign/route";
import { POST as saveInitials } from "@/app/api/me/initials/route";
import { GET as photo } from "@/app/api/photos/[id]/route";
import { ensureOwner } from "@/lib/auth";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const post = (fn: (r: Request) => Promise<Response>, body: unknown) =>
  fn(new Request("http://x", { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": "2.2.2.2", "user-agent": "phone" } }));

let invId = "";
let tenantId = "";
let ownerId = "";

beforeEach(async () => {
  await resetDb();
  fin.calls.length = 0;
  mails.length = 0;
  await seed(example);
  const inv = await db.inventory.findFirstOrThrow();
  invId = inv.id;
  await db.inventory.update({ where: { id: invId }, data: { values: { ...(inv.values as object), "ident.datetime": "2026-11-28T14:00", "sign.entree.place": "Toulouse" } } });
  await ensureOwner();
  ownerId = (await db.user.findFirstOrThrow({ where: { role: "OWNER" } })).id;
  tenantId = (await db.user.create({ data: { username: "loc", passwordHash: "x", role: "TENANT", emailVerifiedAt: new Date() } })).id;
  await linkTenant((await db.lease.findFirstOrThrow()).id, tenantId);
  session.userId = tenantId;
  session.role = "TENANT";
});

const asOwner = () => Object.assign(session, { userId: ownerId, role: "OWNER" as const });

test("the tenant can read the inventory (structure, values, photos, signatures) but not before onboarding", async () => {
  const p = await db.photo.create({ data: { inventoryId: invId, phase: "ENTREE", sectionKey: "sejour", r2Key: "inventories/x/ENTREE/sejour/a.jpg", takenAt: new Date() } });
  const r = await view(new Request("http://x"));
  expect(r.status).toBe(200);
  const d = await r.json();
  expect(d.structure.rooms.length).toBeGreaterThan(0);
  expect(d.values["sign.entree.place"]).toBe("Toulouse");
  expect(d.photos.map((x: { id: string }) => x.id)).toEqual([p.id]);
  expect(d.role).toBe("TENANT");
  // la photo est accessible au locataire (redirection vers l'URL signée)
  const ph = await photo(new Request("http://x"), { params: Promise.resolve({ id: p.id }) });
  expect(ph.status).toBe(302);
  await db.user.update({ where: { id: tenantId }, data: { emailVerifiedAt: null } });
  expect((await view(new Request("http://x"))).status).toBe(403);
});

test("tenant signs from his own account: mention + initials required; replaces his earlier signature", async () => {
  // signatures faites sur le téléphone du bailleur (cas réel)
  for (const role of ["OWNER", "TENANT"] as const)
    await db.signature.create({ data: { docType: "INVENTORY", docId: invId, phase: "ENTREE", role, signerName: role, mention: "Certifié exact", imagePng: PNG, ip: "i", userAgent: "u", contentHash: "old" } });
  const sig = { signerName: "Mohammed", mention: "Certifié exact", imagePng: PNG };
  expect((await post(tenantSign, { ...sig, mention: "ok" })).status).toBe(422);
  const r1 = await post(tenantSign, sig);
  expect(r1.status).toBe(422);
  expect((await r1.json()).error).toMatch(/initiales/i);
  const r2 = await post(tenantSign, { ...sig, initialsPng: PNG });
  expect(r2.status).toBe(200);
  expect((await r2.json()).waitingInitials).toBe(true); // le bailleur n'a pas encore ses initiales
  const tenantSigs = await db.signature.findMany({ where: { docType: "INVENTORY", role: "TENANT" } });
  expect(tenantSigs).toHaveLength(1);
  expect(tenantSigs[0].ip).toBe("2.2.2.2");
  expect(tenantSigs[0].passwordVerified).toBe(true);
  expect(tenantSigs[0].contentHash).not.toBe("old");
  expect(fin.calls).toEqual([]);
  // le bailleur ajoute ses initiales depuis le tableau de bord -> le PDF est créé
  asOwner();
  expect((await post(saveInitials, { initialsPng: PNG })).status).toBe(200);
  expect(fin.calls).toEqual([invId]);
});

test("tenant signing when everything is ready finalizes immediately", async () => {
  await db.user.update({ where: { id: ownerId }, data: { initialsPng: PNG } });
  await db.signature.create({ data: { docType: "INVENTORY", docId: invId, phase: "ENTREE", role: "OWNER", signerName: "H", mention: "Certifié exact", imagePng: PNG, ip: "i", userAgent: "u", contentHash: "h" } });
  const r = await post(tenantSign, { signerName: "M", mention: "Certifié exact", imagePng: PNG, initialsPng: PNG });
  expect(r.status).toBe(200);
  expect(fin.calls).toEqual([invId]);
});

test("tenant cannot sign a locked inventory, and the owner cannot use the tenant route", async () => {
  await db.inventory.update({ where: { id: invId }, data: { entreeLockedAt: new Date() } });
  expect((await post(tenantSign, { signerName: "M", mention: "Certifié exact", imagePng: PNG, initialsPng: PNG })).status).toBe(409);
  asOwner();
  expect((await post(tenantSign, { signerName: "M", mention: "Certifié exact", imagePng: PNG, initialsPng: PNG })).status).toBe(403);
});

describe("rappel au locataire par email", () => {
  test("sends a simple step-by-step email to the tenant with a button to the inventory page", async () => {
    const { POST: remind } = await import("@/app/api/inventory/remind/route");
    await db.user.update({ where: { id: tenantId }, data: { email: "loc@x.fr" } });
    await db.signature.create({ data: { docType: "INVENTORY", docId: invId, phase: "ENTREE", role: "OWNER", signerName: "H", mention: "Certifié exact", imagePng: PNG, ip: "i", userAgent: "u", contentHash: "h" } });
    session.userId = tenantId;
    session.role = "TENANT";
    expect((await remind(new Request("http://x"))).status).toBe(403); // réservé au bailleur
    asOwner();
    const r = await remind(new Request("http://x"));
    expect(r.status).toBe(200);
    expect((await r.json()).to).toBe("loc@x.fr");
    expect(mails).toHaveLength(1);
    const m = mails[0];
    expect(m.to).toEqual(["loc@x.fr"]);
    expect(m.subject).toMatch(/état des lieux/i);
    expect(m.html).toContain("/etat-des-lieux");
    expect(m.text).toMatch(/Certifié exact/);
    expect(m.text).toMatch(/initiales/i);
  });

  test("refuses when the tenant has already signed or the inventory is locked", async () => {
    const { POST: remind } = await import("@/app/api/inventory/remind/route");
    asOwner();
    await db.signature.create({ data: { docType: "INVENTORY", docId: invId, phase: "ENTREE", role: "TENANT", signerName: "M", mention: "Certifié exact", imagePng: PNG, ip: "i", userAgent: "u", contentHash: "h" } });
    expect((await remind(new Request("http://x"))).status).toBe(409);
    await db.signature.deleteMany({});
    await db.inventory.update({ where: { id: invId }, data: { entreeLockedAt: new Date() } });
    expect((await remind(new Request("http://x"))).status).toBe(409);
    expect(mails).toHaveLength(0);
  });
});

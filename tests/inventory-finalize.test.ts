import { beforeEach, expect, test, vi } from "vitest";
import sharp from "sharp";
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";
import example from "../private/seed.example.json";
import { seed } from "../scripts/seed";
import { viewOf } from "./fixtures";
import { getInventory } from "@/lib/inventory/store";

const { session, fin } = vi.hoisted(() => ({
  session: {} as { userId?: string; role?: "OWNER" | "TENANT" },
  fin: { calls: [] as string[] },
}));
vi.mock("@/lib/session", () => ({ getSession: async () => session }));
vi.mock("@/lib/inventory/finalize", async (orig) => {
  const real = await orig<typeof import("@/lib/inventory/finalize")>();
  return { ...real, finalizeInventory: async (i: { id: string }) => void fin.calls.push(i.id) };
});

import { POST as sign } from "@/app/api/inventory/sign/route";
import { ensureOwner, inviteTenant } from "@/lib/auth";
import { renderInventoryPdf } from "@/lib/inventory/pdf";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
let invId = "";
let tenantPw = "";
const call = (b: Record<string, unknown>) => sign(new Request("http://x", { method: "POST", body: JSON.stringify({ mention: "Certifié exact", imagePng: PNG, ...b }) }));

beforeEach(async () => {
  await resetDb();
  fin.calls.length = 0;
  await seed(example);
  const inv = await db.inventory.findFirstOrThrow();
  invId = inv.id;
  await db.inventory.update({ where: { id: invId }, data: { values: { ...(inv.values as object), "ident.datetime": "2026-11-28T09:00", "sign.entree.place": "Toulouse" } } });
  await ensureOwner();
  tenantPw = (await inviteTenant(await viewOf(inv.leaseId), { fullName: example.conditions.tenantName, email: "loc@x.fr" })).password!;
  await db.user.updateMany({ data: { initialsPng: PNG, emailVerifiedAt: new Date(), mustChangePassword: false } });
  const o = await db.user.findFirstOrThrow({ where: { role: "OWNER" } });
  session.userId = o.id;
  session.role = "OWNER";
});

test("tenant signature requires the tenant's password", async () => {
  expect((await call({ role: "TENANT", signerName: "M", tenantPassword: "wrong" })).status).toBe(401);
  expect(await db.signature.count()).toBe(0);
  expect((await call({ role: "TENANT", signerName: "M", tenantPassword: tenantPw })).status).toBe(200);
  expect((await db.signature.findFirstOrThrow()).passwordVerified).toBe(true);
});

test("owner signing under another name records the representative; both → finalize", async () => {
  expect((await call({ role: "OWNER", signerName: "Autre Personne" })).status).toBe(200);
  const v = (await db.inventory.findUniqueOrThrow({ where: { id: invId } })).values as Record<string, string>;
  expect(v["parties.ownerRep"]).toBe("Autre Personne");
  expect(await db.signature.count()).toBe(1);
  await call({ role: "TENANT", signerName: "M", tenantPassword: tenantPw });
  expect(fin.calls).toEqual([invId]);
});

test("wrong mention refused", async () => {
  expect((await call({ role: "OWNER", signerName: "X", mention: "Lu et approuvé" })).status).toBe(422);
});

test("PDF shows representative, photos and certificate", async () => {
  const jpg = await sharp({ create: { width: 2000, height: 1500, channels: 3, background: "#888" } }).jpeg().toBuffer();
  const inv = await db.inventory.findFirstOrThrow();
  const lease = await db.lease.findFirstOrThrow();
  const photos = [
    { id: "p1", inventoryId: invId, phase: "ENTREE" as const, sectionKey: "wc", r2Key: "k1", caption: "Cuvette", takenAt: new Date() },
    { id: "p2", inventoryId: invId, phase: "ENTREE" as const, sectionKey: "furniture", r2Key: "k2", caption: null, takenAt: new Date() },
  ];
  const sig = { id: "s", docType: "INVENTORY" as const, docId: invId, phase: "ENTREE" as const, role: "OWNER" as const, signerName: "Autre Personne", mention: "Certifié exact", imagePng: PNG, ip: "i", userAgent: "u", contentHash: "h", passwordVerified: false, signedAt: new Date(), userId: null };
  const bytes = await renderInventoryPdf(
    { structure: inv.structure as never, values: { ...(inv.values as Record<string, string>), "parties.ownerRep": "Autre Personne" }, conditions: lease.conditions as never },
    photos.map((p) => ({ ...p, bytes: jpg })),
    [sig],
  );
  const text = (await pdfParse(Buffer.from(bytes))).text.replace(/\s+/g, " ");
  expect(text).toContain("représentée par Autre Personne");
  expect(text).toContain("Photos — WC");
  expect(text).toContain("Photos — Mobilier et équipements");
  expect(text).toContain("Certificat de signature");
  expect(bytes.byteLength).toBeLessThan(2_000_000);
});

test("finalizeInventory stores the PDF once and emails both parties", async () => {
  const { finalizeInventory } = await vi.importActual<typeof import("@/lib/inventory/finalize")>("@/lib/inventory/finalize");
  for (const role of ["OWNER", "TENANT"] as const)
    await db.signature.create({ data: { docType: "INVENTORY", docId: invId, phase: "ENTREE", role, signerName: role, mention: "Certifié exact", imagePng: PNG, ip: "i", userAgent: "u", contentHash: "h" } });
  await db.lease.updateMany({ data: { tenantFields: { tenantEmail: "loc@x.fr" }, ownerFields: { ownerEmail: "proprio@x.fr" } } });
  const puts: string[] = [];
  const mails: { to: string[] }[] = [];
  const deps = {
    putObject: async (k: string) => void puts.push(k),
    getObject: async () => Buffer.alloc(0),
    sendMail: async (m: { to: string[] }) => void mails.push(m),
  };
  const owner = await db.user.findFirstOrThrow({ where: { role: "OWNER" } });
  await finalizeInventory(await getInventory(owner), deps);
  await finalizeInventory(await getInventory(owner), deps);
  expect(puts).toEqual([`accounts/acc_legacy/inventories/${invId}/edl-entree.pdf`]);
  expect(mails.map((m) => m.to[0]).sort()).toEqual(["loc@x.fr", "proprio@x.fr"]);
  const inv = await db.inventory.findUniqueOrThrow({ where: { id: invId } });
  expect(inv.entreePdfKey).toBe(`accounts/acc_legacy/inventories/${invId}/edl-entree.pdf`);
});

test("PDF renders whatever the photo layout across page breaks (portrait photos, all graded, both signatures)", async () => {
  const jpg = await sharp({ create: { width: 750, height: 1000, channels: 3, background: "#7a9" } }).jpeg().toBuffer();
  const inv = await db.inventory.findFirstOrThrow();
  const st = inv.structure as unknown as import("@/lib/inventory/template").InventoryStructure;
  const values: Record<string, string> = { ...(inv.values as Record<string, string>), "ident.datetime": "2026-11-28T10:00", "sign.entree.place": "Toulouse", "meter.0.entree": "1000", "key.0.entree": "2" };
  for (const r of st.rooms) r.elements.forEach((_, i) => (values[`room.${r.key}.${i}.entree`] = "B"));
  for (const f of st.furniture) values[`furn.${f.key}.entree`] = "B";
  const sections = ["meters", ...st.rooms.map((r) => r.key), "furniture"];
  const sig = (role: "OWNER" | "TENANT") => ({ id: role, docType: "INVENTORY" as const, docId: invId, phase: "ENTREE" as const, role, signerName: role, mention: "Certifié exact", imagePng: PNG, ip: "1.2.3.4", userAgent: "ua", contentHash: "h", passwordVerified: role === "TENANT", signedAt: new Date(), userId: null });
  for (const perSection of [1, 2, 3]) {
    const photos = sections.flatMap((sectionKey, si) =>
      Array.from({ length: perSection }, (_, k) => ({ id: `${si}-${k}`, inventoryId: invId, phase: "ENTREE" as const, sectionKey, r2Key: `k${si}-${k}`, caption: null, takenAt: new Date(), createdAt: new Date(), bytes: jpg })),
    );
    const bytes = await renderInventoryPdf({ structure: st, values, conditions: example.conditions as never }, photos, [sig("OWNER"), sig("TENANT")]);
    expect(bytes.byteLength).toBeGreaterThan(1000);
  }
}, 120_000);

test("PDF pages are numbered « Page X / Y »", async () => {
  const inv = await db.inventory.findFirstOrThrow();
  const bytes = await renderInventoryPdf({ structure: inv.structure as never, values: inv.values as never, conditions: example.conditions as never }, [], []);
  const text = (await pdfParse(Buffer.from(bytes))).text;
  expect(text).toMatch(/Page 1 \/ \d+/);
});

test("inventory signature needs the signer's initials when none are on file, and keeps them", async () => {
  await db.user.updateMany({ where: { role: "TENANT" }, data: { initialsPng: null } });
  const r1 = await call({ role: "TENANT", signerName: "M", tenantPassword: tenantPw });
  expect(r1.status).toBe(422);
  expect((await r1.json()).error).toMatch(/initiales/i);
  expect((await call({ role: "TENANT", signerName: "M", tenantPassword: tenantPw, initialsPng: PNG })).status).toBe(200);
  expect((await db.user.findFirstOrThrow({ where: { role: "TENANT" } })).initialsPng).toBe(PNG);
});

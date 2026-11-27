import { beforeEach, expect, test, vi } from "vitest";
import sharp from "sharp";
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";
import example from "../private/seed.example.json";
import { seed } from "../scripts/seed";
import type { MailInput } from "@/lib/mail";

const { session, fin } = vi.hoisted(() => ({
  session: {} as { userId?: string; role?: "OWNER" | "TENANT" },
  fin: { calls: [] as string[] },
}));
vi.mock("@/lib/session", () => ({ getSession: async () => session }));
vi.mock("@/lib/inventory/finalize", async (orig) => {
  const real = await orig<typeof import("@/lib/inventory/finalize")>();
  return { ...real, finalizeInventory: async (id: string) => void fin.calls.push(id) };
});

import { POST as sign } from "@/app/api/inventory/sign/route";
import { ensureOwner, createTenantAccess } from "@/lib/auth";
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
  tenantPw = (await createTenantAccess()).password;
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
  const sig = { id: "s", docType: "INVENTORY" as const, docId: invId, phase: "ENTREE" as const, role: "OWNER" as const, signerName: "Autre Personne", mention: "Certifié exact", imagePng: PNG, ip: "i", userAgent: "u", contentHash: "h", passwordVerified: false, signedAt: new Date() };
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

test("finalizeInventory emails once and falls back to a link", async () => {
  const { finalizeInventory } = await vi.importActual<typeof import("@/lib/inventory/finalize")>("@/lib/inventory/finalize");
  await db.lease.updateMany({ data: { tenantFields: { tenantEmail: "loc@x.fr" } } });
  for (const role of ["OWNER", "TENANT"] as const)
    await db.signature.create({ data: { docType: "INVENTORY", docId: invId, phase: "ENTREE", role, signerName: role, mention: "Certifié exact", imagePng: PNG, ip: "i", userAgent: "u", contentHash: "h" } });
  const mails: MailInput[] = [];
  const deps = {
    sendMail: async (m: MailInput) => void mails.push(m),
    putObject: async () => {},
    getObject: async () => Buffer.alloc(0),
    presignGet: async (k: string) => `https://r2/${k}`,
  };
  await finalizeInventory(invId, deps, { maxAttachmentBytes: 10 });
  await finalizeInventory(invId, deps);
  expect(mails).toHaveLength(1);
  expect(mails[0].to.sort()).toEqual(["loc@x.fr", "owner@example.test"]);
  expect(mails[0].text).toContain("https://r2/");
  const inv = await db.inventory.findUniqueOrThrow({ where: { id: invId } });
  expect(inv.entreePdfKey).toBe(`inventories/${invId}/edl-entree.pdf`);
});

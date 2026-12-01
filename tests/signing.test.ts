import { beforeEach, expect, test, vi } from "vitest";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";
import example from "../private/seed.example.json";
import { seed } from "../scripts/seed";
import { linkTenant } from "./fixtures";

const { session, finalize } = vi.hoisted(() => ({
  session: {} as { userId?: string; role?: "OWNER" | "TENANT" },
  finalize: vi.fn(async (_l: unknown): Promise<{ emailError?: string } | undefined> => undefined),
}));
vi.mock("@/lib/session", () => ({ getSession: async () => session }));
vi.mock("@/lib/lease/finalize", () => ({ finalizeLease: finalize }));

import { bothSigned, contentHash, invalidateSignatures, recordSignature } from "@/lib/signing";
import { POST as signLease } from "@/app/api/lease/sign/route";
import { ensureOwner } from "@/lib/auth";

const base = { docType: "LEASE" as const, docId: "d1", signerName: "X", mention: "Lu et approuvé", imagePng: "data:image/png;base64,AA", ip: "1.1.1.1", userAgent: "ua", content: { a: 1 } };

beforeEach(async () => {
  await resetDb();
  finalize.mockClear();
});

test("contentHash is key-order independent", () => {
  expect(contentHash({ a: 1, b: { c: 2, d: 3 } })).toBe(contentHash({ b: { d: 3, c: 2 }, a: 1 }));
  expect(contentHash({ a: 1 })).not.toBe(contentHash({ a: 2 }));
});

test("both signed, then invalidated", async () => {
  await recordSignature({ ...base, role: "OWNER" });
  expect(await bothSigned("LEASE", "d1")).toBe(false);
  await recordSignature({ ...base, role: "TENANT" });
  await recordSignature({ ...base, role: "TENANT" });
  expect(await db.signature.count()).toBe(2);
  expect(await bothSigned("LEASE", "d1")).toBe(true);
  expect(await invalidateSignatures("LEASE", "d1")).toBe(2);
  expect(await bothSigned("LEASE", "d1")).toBe(false);
});

function req(body: unknown) {
  return new Request("http://x/api/lease/sign", { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": "9.9.9.9", "user-agent": "test" } });
}

async function setup() {
  const lease = await seed(example);
  await ensureOwner();
  const owner = await db.user.update({ where: { username: process.env.OWNER_USERNAME! }, data: { initialsPng: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" } });
  // un locataire déjà inscrit, avec ses initiales
  const t0 = await db.user.create({ data: { username: "t0", passwordHash: "x", role: "TENANT", emailVerifiedAt: new Date(), initialsPng: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" } });
  await linkTenant(lease.id, t0.id);
  session.userId = owner.id;
  session.role = "OWNER";
  return lease;
}

const ownerFields = { ownerEmail: "o@x.fr", ownerPhone: "1", startDate: "2026-11-28", iban: "FR76", visaNumber: "V1", heating: "collectif", noiseZone: "n'est pas", pastDisaster: "n'a pas subi", signPlace: "Toulouse", signDate: "2026-11-28" };
const tenantFields = { tenantBirth: "x", tenantAddress: "y", tenantEmail: "t@x.fr", tenantPhone: "2" };

test("sign refuses when required fields are empty", async () => {
  const lease = await setup();
  await db.lease.update({ where: { id: lease.id }, data: { ownerFields } });
  const res = await signLease(req({ signerName: "H", mention: "Lu et approuvé", imagePng: "data:image/png;base64,AA" }));
  expect(res.status).toBe(422);
});

test("sign accepts mention with odd case/spaces and finalizes when both signed", async () => {
  const lease = await setup();
  await db.lease.update({ where: { id: lease.id }, data: { ownerFields, tenantFields } });
  const r1 = await signLease(req({ signerName: "H", mention: " lu et approuvé ", imagePng: "data:image/png;base64,AA" }));
  expect(r1.status).toBe(200);
  expect(finalize).not.toHaveBeenCalled();
  const t = await db.user.create({ data: { username: "t", passwordHash: "x", role: "TENANT", emailVerifiedAt: new Date(), initialsPng: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" } });
  await linkTenant(lease.id, t.id);
  session.userId = t.id;
  session.role = "TENANT";
  const bad = await signLease(req({ signerName: "M", mention: "ok", imagePng: "data:image/png;base64,AA" }));
  expect(bad.status).toBe(422);
  const r2 = await signLease(req({ signerName: "M", mention: "Lu et approuvé", imagePng: "data:image/png;base64,AA" }));
  expect(r2.status).toBe(200);
  expect(finalize).toHaveBeenCalledWith(expect.objectContaining({ id: lease.id }));
  const sig = await db.signature.findFirstOrThrow({ where: { role: "TENANT" } });
  expect(sig.ip).toBe("9.9.9.9");
});

test("a failing PDF step after the last signature still returns 200 with a warning", async () => {
  const lease = await setup();
  await db.lease.update({ where: { id: lease.id }, data: { ownerFields, tenantFields } });
  finalize.mockRejectedValueOnce(new Error("r2 down"));
  await db.signature.create({ data: { docType: "LEASE", docId: lease.id, role: "TENANT", signerName: "M", mention: "Lu et approuvé", imagePng: "p", ip: "i", userAgent: "u", contentHash: "h" } });
  const r = await signLease(req({ signerName: "H", mention: "Lu et approuvé", imagePng: "data:image/png;base64,AA" }));
  expect(r.status).toBe(200);
  expect((await r.json()).pdfError).toMatch(/tableau de bord/i);
});

test("an email failure after the last signature is reported but the signature stands", async () => {
  const lease = await setup();
  await db.lease.update({ where: { id: lease.id }, data: { ownerFields, tenantFields } });
  finalize.mockResolvedValueOnce({ emailError: "Mailjet 401" });
  await db.signature.create({ data: { docType: "LEASE", docId: lease.id, role: "TENANT", signerName: "M", mention: "Lu et approuvé", imagePng: "p", ip: "i", userAgent: "u", contentHash: "h" } });
  const r = await signLease(req({ signerName: "H", mention: "Lu et approuvé", imagePng: "data:image/png;base64,AA" }));
  expect(r.status).toBe(200);
  expect((await r.json()).emailError).toMatch(/email/i);
});

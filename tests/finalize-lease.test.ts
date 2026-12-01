import { beforeEach, expect, test, vi } from "vitest";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";
import { PDFDocument } from "pdf-lib";
import example from "../private/seed.example.json";
import { seed } from "../scripts/seed";
import { viewOf } from "./fixtures";
import { finalizeLease, emailLease } from "@/lib/lease/finalize";
import type { MailInput } from "@/lib/mail";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

function fakeDeps(annexBytes: Uint8Array) {
  const store = new Map<string, Uint8Array>();
  return {
    store,
    deps: {
      putObject: vi.fn(async (k: string, b: Uint8Array | Buffer) => void store.set(k, b)),
      getObject: vi.fn(async () => Buffer.from(annexBytes)),
      sendMail: vi.fn(async (_m: MailInput) => {}),
    },
  };
}

async function prepare() {
  const lease = await seed(example);
  await db.lease.update({ where: { id: lease.id }, data: { tenantFields: { tenantEmail: "loc@x.fr" }, ownerFields: { ownerEmail: "proprio@x.fr" } } });
  for (const role of ["OWNER", "TENANT"] as const)
    await db.signature.create({ data: { docType: "LEASE", docId: lease.id, role, signerName: role, mention: "Lu et approuvé", imagePng: PNG, ip: "i", userAgent: "u", contentHash: "h" } });
  await db.annex.create({ data: { title: "Notice", position: 1, r2Key: "annexes/1.pdf", propertyId: lease.propertyId } });
  const a = await PDFDocument.create();
  a.addPage();
  a.addPage();
  return { lease, annex: await a.save() };
}

beforeEach(resetDb);

test("finalize locks, appends annexes, stores the PDF once", async () => {
  const { lease, annex } = await prepare();
  const f = fakeDeps(annex);
  await finalizeLease(await viewOf(lease.id), f.deps);
  await finalizeLease(await viewOf(lease.id), f.deps);
  expect(f.deps.putObject).toHaveBeenCalledTimes(1);
  const stored = f.store.get(`accounts/acc_legacy/leases/${lease.id}/bail-signe.pdf`)!;
  expect(Buffer.from(stored.slice(0, 4)).toString()).toBe("%PDF");
  const total = (await PDFDocument.load(stored)).getPageCount();
  expect(total).toBeGreaterThan(2);
  const l = await db.lease.findUniqueOrThrow({ where: { id: lease.id } });
  expect(l.lockedAt).not.toBeNull();
  expect(l.pdfKey).toBe(`accounts/acc_legacy/leases/${lease.id}/bail-signe.pdf`);
});

test("a failed upload unlocks the lease so it can be retried", async () => {
  const { lease, annex } = await prepare();
  const f = fakeDeps(annex);
  f.deps.putObject.mockRejectedValueOnce(new Error("r2 down"));
  await expect(finalizeLease(await viewOf(lease.id), f.deps)).rejects.toThrow("r2 down");
  let l = await db.lease.findUniqueOrThrow({ where: { id: lease.id } });
  expect(l.lockedAt).toBeNull();
  await finalizeLease(await viewOf(lease.id), f.deps);
  l = await db.lease.findUniqueOrThrow({ where: { id: lease.id } });
  expect(l.pdfKey).not.toBeNull();
});

test("finalize emails the signed lease to owner and tenant, once, with the PDF attached", async () => {
  const { lease, annex } = await prepare();
  const f = fakeDeps(annex);
  await finalizeLease(await viewOf(lease.id), f.deps);
  await finalizeLease(await viewOf(lease.id), f.deps);
  // un email personnalisé par destinataire
  expect(f.deps.sendMail).toHaveBeenCalledTimes(2);
  const mails = f.deps.sendMail.mock.calls.map((c) => c[0]);
  expect(mails.map((m) => m.to[0]).sort()).toEqual(["loc@x.fr", "proprio@x.fr"]);
  const toTenant = mails.find((m) => m.to[0] === "loc@x.fr")!;
  expect(toTenant.html).toContain(`Bonjour ${example.conditions.tenantName}`);
  expect(toTenant.html).toContain(example.conditions.address);
  expect(Buffer.from(toTenant.attachment!.bytes.slice(0, 4)).toString()).toBe("%PDF");
});

test("an email failure keeps the signed PDF and reports the error", async () => {
  const { lease, annex } = await prepare();
  const f = fakeDeps(annex);
  f.deps.sendMail.mockRejectedValueOnce(new Error("mailjet down"));
  const r = await finalizeLease(await viewOf(lease.id), f.deps);
  expect(r?.emailError).toMatch(/mailjet down/);
  const l = await db.lease.findUniqueOrThrow({ where: { id: lease.id } });
  expect(l.pdfKey).not.toBeNull();
  expect(l.lockedAt).not.toBeNull();
  await emailLease(await viewOf(lease.id), f.deps);
  expect(f.deps.sendMail.mock.calls.length).toBeGreaterThanOrEqual(3);
});

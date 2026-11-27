import { beforeEach, expect, test, vi } from "vitest";
import { resetDb } from "./helpers";
import { db } from "@/lib/db";
import { PDFDocument } from "pdf-lib";
import example from "../private/seed.example.json";
import { seed } from "../scripts/seed";
import { finalizeLease } from "@/lib/lease/finalize";
import type { MailInput } from "@/lib/mail";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

function fakeDeps(annexBytes: Uint8Array) {
  const store = new Map<string, Uint8Array>();
  const mails: MailInput[] = [];
  return {
    store,
    mails,
    deps: {
      sendMail: vi.fn(async (m: MailInput) => void mails.push(m)),
      putObject: vi.fn(async (k: string, b: Uint8Array | Buffer) => void store.set(k, b)),
      getObject: vi.fn(async () => Buffer.from(annexBytes)),
      presignGet: vi.fn(async (k: string) => `https://r2.example/${k}`),
    },
  };
}

async function prepare() {
  const lease = await seed(example);
  await db.lease.update({ where: { id: lease.id }, data: { tenantFields: { tenantEmail: "loc@x.fr" } } });
  for (const role of ["OWNER", "TENANT"] as const)
    await db.signature.create({ data: { docType: "LEASE", docId: lease.id, role, signerName: role, mention: "Lu et approuvé", imagePng: PNG, ip: "i", userAgent: "u", contentHash: "h" } });
  await db.annex.create({ data: { title: "Notice", position: 1, r2Key: "annexes/1.pdf" } });
  const a = await PDFDocument.create();
  a.addPage();
  a.addPage();
  return { lease, annex: await a.save() };
}

beforeEach(resetDb);

test("finalize locks, appends annexes, emails both once", async () => {
  const { lease, annex } = await prepare();
  const f = fakeDeps(annex);
  await finalizeLease(lease.id, f.deps);
  await finalizeLease(lease.id, f.deps);
  expect(f.mails).toHaveLength(1);
  expect(f.mails[0].to.sort()).toEqual(["loc@x.fr", "owner@example.test"]);
  const att = f.mails[0].attachments![0];
  expect(Buffer.from(att.content.slice(0, 4)).toString()).toBe("%PDF");
  const stored = f.store.get(`leases/${lease.id}/bail-signe.pdf`)!;
  const total = (await PDFDocument.load(stored)).getPageCount();
  expect(total).toBeGreaterThan(2);
  const l = await db.lease.findUniqueOrThrow({ where: { id: lease.id } });
  expect(l.lockedAt).not.toBeNull();
  expect(l.pdfKey).toBe(`leases/${lease.id}/bail-signe.pdf`);
});

test("finalize sends a link when the PDF is over 20 MB", async () => {
  const { lease } = await prepare();
  await db.annex.deleteMany();
  const f = fakeDeps(new Uint8Array());
  await finalizeLease(lease.id, { ...f.deps }, { maxAttachmentBytes: 10 });
  expect(f.mails[0].attachments ?? []).toHaveLength(0);
  expect(f.mails[0].text).toContain("https://r2.example/");
});

test("a failed email unlocks the lease so it can be retried", async () => {
  const { lease, annex } = await prepare();
  const f = fakeDeps(annex);
  f.deps.sendMail.mockRejectedValueOnce(new Error("smtp down"));
  await expect(finalizeLease(lease.id, f.deps)).rejects.toThrow("smtp down");
  let l = await db.lease.findUniqueOrThrow({ where: { id: lease.id } });
  expect(l.lockedAt).toBeNull();
  await finalizeLease(lease.id, f.deps);
  l = await db.lease.findUniqueOrThrow({ where: { id: lease.id } });
  expect(l.pdfKey).not.toBeNull();
  expect(f.mails).toHaveLength(1);
});
